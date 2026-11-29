import { z } from "zod";
import { safeUrlSchema } from "@/lib/domain";
import { requireServerEnv } from "@/lib/env";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, HttpError, json, readJson } from "@/lib/server/http";
import { readWorkspace } from "@/lib/server/repository";

export const dynamic = "force-dynamic";

const VEO_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/veo-2.0-generate-001:predictLongRunning";
const VEO_OP_BASE = "https://generativelanguage.googleapis.com/v1beta";

const veoRequestSchema = z.object({
  episodeId: z.string().uuid(),
  sceneId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(30000),
  aspectRatio: z.enum(["9:16", "16:9"]),
  durationSeconds: z.number().int().min(5).max(8),
});

const veoOperationSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^models\/[a-zA-Z0-9._-]+\/operations\/[a-zA-Z0-9._-]+$/)
    .max(512),
});

const googleErrorSchema = z.object({
  error: z
    .object({
      message: z.string().optional(),
      status: z.string().optional(),
    })
    .optional(),
});

const operationStatusSchema = z.object({
  name: z.string().optional(),
  done: z.boolean().optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .optional(),
  response: z
    .object({
      generateVideoResponse: z
        .object({
          generatedSamples: z
            .array(
              z.object({
                video: z.object({ uri: z.string().optional() }).optional(),
              }),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

function sanitizeUpstreamMessage(
  raw: unknown,
  apiKey: string,
  fallback: string,
): string {
  const parsed = googleErrorSchema.safeParse(raw);
  const message = parsed.success ? parsed.data.error?.message?.trim() : "";
  if (!message) return fallback;
  const redacted = message.split(apiKey).join("[redacted]");
  return redacted.slice(0, 300);
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const input = veoRequestSchema.parse(await readJson(request, 65536));
    const { state } = await readWorkspace(client, user.id);
    const episode = state.episodes.find((item) => item.id === input.episodeId);
    if (!episode) {
      throw new HttpError(404, "This episode was not found in your workspace.");
    }
    const { geminiApiKey } = requireServerEnv();
    if (!geminiApiKey) {
      throw new HttpError(
        503,
        "Direct Veo API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow / Veo browser handoff instead.",
        "VEO_API_UNCONFIGURED",
      );
    }

    let upstream: Response;
    try {
      upstream = await fetch(VEO_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiApiKey,
        },
        body: JSON.stringify({
          instances: [{ prompt: input.prompt }],
          parameters: {
            aspectRatio: input.aspectRatio,
            durationSeconds: input.durationSeconds,
            sampleCount: 1,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new HttpError(
        502,
        "Could not reach the Google Gemini Veo API. Try again or use Google Flow / Veo directly.",
        "VEO_API_UNREACHABLE",
      );
    }

    const upstreamBody: unknown = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) {
        throw new HttpError(
          502,
          "Google Veo API rejected the server GEMINI_API_KEY configuration.",
          "VEO_API_REJECTED",
        );
      }
      if (upstream.status === 429) {
        throw new HttpError(
          429,
          sanitizeUpstreamMessage(
            upstreamBody,
            geminiApiKey,
            "Google Veo API rate limit reached. Retry later or use Google Flow / Veo.",
          ),
          "VEO_API_RATE_LIMITED",
        );
      }
      const status =
        upstream.status === 400 || upstream.status === 422 ? 400 : 502;
      throw new HttpError(
        status,
        sanitizeUpstreamMessage(
          upstreamBody,
          geminiApiKey,
          "Google Veo API rejected the generation request.",
        ),
        status === 400 ? "VEO_API_REJECTED" : "VEO_API_ERROR",
      );
    }

    const operation = veoOperationSchema.safeParse(upstreamBody);
    if (!operation.success) {
      throw new HttpError(
        502,
        "Google Veo API returned an unexpected operation payload.",
        "VEO_API_INVALID_RESPONSE",
      );
    }

    return json(
      {
        operationName: operation.data.name,
        episodeId: input.episodeId,
        sceneId: input.sceneId,
        model: "veo-2.0-generate-001",
        status: "submitted",
      },
      202,
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request) {
  try {
    await requireOwner();
    const operationName = veoOperationSchema.shape.name.parse(
      new URL(request.url).searchParams.get("operationName") || "",
    );
    const { geminiApiKey } = requireServerEnv();
    if (!geminiApiKey) {
      throw new HttpError(
        503,
        "Direct Veo API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow / Veo browser handoff instead.",
        "VEO_API_UNCONFIGURED",
      );
    }

    let upstream: Response;
    try {
      upstream = await fetch(`${VEO_OP_BASE}/${operationName}`, {
        headers: { "x-goog-api-key": geminiApiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new HttpError(
        502,
        "Could not reach the Google Gemini Veo API.",
        "VEO_API_UNREACHABLE",
      );
    }

    const body: unknown = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      throw new HttpError(
        upstream.status === 404 ? 404 : 502,
        sanitizeUpstreamMessage(
          body,
          geminiApiKey,
          "Could not check Veo operation status.",
        ),
        "VEO_API_ERROR",
      );
    }

    const parsed = operationStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new HttpError(
        502,
        "Google Veo API returned an unexpected status payload.",
        "VEO_API_INVALID_RESPONSE",
      );
    }
    if (parsed.data.error?.message) {
      return json({
        operationName,
        done: true,
        status: "failed",
        error: parsed.data.error.message.split(geminiApiKey).join("[redacted]").slice(0, 300),
      });
    }

    const rawUri =
      parsed.data.response?.generateVideoResponse?.generatedSamples?.[0]?.video
        ?.uri;
    const safeUri = rawUri && safeUrlSchema.safeParse(rawUri).success
      ? rawUri
      : undefined;

    return json({
      operationName,
      done: Boolean(parsed.data.done),
      status: parsed.data.done ? "completed" : "running",
      ...(safeUri ? { outputUrl: safeUri } : {}),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
