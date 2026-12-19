import { z } from "zod";
import { lyriaModels } from "@/lib/domain";
import { requireServerEnv } from "@/lib/env";
import { requireOwner, requireSameOrigin } from "@/lib/server/auth";
import { errorResponse, HttpError, json, readJson } from "@/lib/server/http";
import { readWorkspace } from "@/lib/server/repository";

export const dynamic = "force-dynamic";

const LYRIA_INTERACTIONS_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

const lyriaRequestSchema = z.object({
  episodeId: z.string().uuid(),
  cueId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(30000),
  model: z.enum(lyriaModels).default("lyria-3-clip-preview"),
});

const googleErrorSchema = z.object({
  error: z
    .object({
      message: z.string().optional(),
      status: z.string().optional(),
    })
    .optional(),
});

const lyriaInteractionResponseSchema = z.object({
  id: z.string().optional(),
  output_audio: z
    .object({
      data: z.string().optional(),
      mime_type: z.string().optional(),
    })
    .optional(),
  outputs: z
    .array(
      z.object({
        type: z.string().optional(),
        data: z.string().optional(),
        mime_type: z.string().optional(),
      }),
    )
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
  return message.split(apiKey).join("[redacted]").slice(0, 300);
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const { client, user } = await requireOwner();
    const input = lyriaRequestSchema.parse(await readJson(request, 65536));
    const { state } = await readWorkspace(client, user.id);
    const episode = state.episodes.find((item) => item.id === input.episodeId);
    if (!episode) {
      throw new HttpError(404, "This episode was not found in your workspace.");
    }
    const { geminiApiKey } = requireServerEnv();
    if (!geminiApiKey) {
      throw new HttpError(
        503,
        "Direct Lyria API is disabled because GEMINI_API_KEY is not configured. Use the authorized Google Flow Music browser handoff instead.",
        "LYRIA_API_UNCONFIGURED",
      );
    }

    let upstream: Response;
    try {
      upstream = await fetch(LYRIA_INTERACTIONS_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiApiKey,
        },
        body: JSON.stringify({
          model: input.model,
          input: input.prompt,
        }),
        signal: AbortSignal.timeout(120000),
      });
    } catch {
      throw new HttpError(
        502,
        "Could not reach the Google Gemini Lyria API. Try again or use Google Flow Music directly.",
        "LYRIA_API_UNREACHABLE",
      );
    }

    const upstreamBody: unknown = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) {
        throw new HttpError(
          502,
          "Google Lyria API rejected the server GEMINI_API_KEY configuration.",
          "LYRIA_API_REJECTED",
        );
      }
      if (upstream.status === 429) {
        throw new HttpError(
          429,
          sanitizeUpstreamMessage(
            upstreamBody,
            geminiApiKey,
            "Google Lyria API rate limit reached. Retry later or use Google Flow Music.",
          ),
          "LYRIA_API_RATE_LIMITED",
        );
      }
      const status =
        upstream.status === 400 || upstream.status === 422 ? 400 : 502;
      throw new HttpError(
        status,
        sanitizeUpstreamMessage(
          upstreamBody,
          geminiApiKey,
          "Google Lyria API rejected the music generation request.",
        ),
        status === 400 ? "LYRIA_API_REJECTED" : "LYRIA_API_ERROR",
      );
    }

    const parsed = lyriaInteractionResponseSchema.safeParse(upstreamBody);
    if (!parsed.success) {
      throw new HttpError(
        502,
        "Google Lyria API returned an unexpected payload.",
        "LYRIA_API_INVALID_RESPONSE",
      );
    }

    const outputAudio =
      parsed.data.output_audio?.data
        ? {
            data: parsed.data.output_audio.data,
            mimeType: parsed.data.output_audio.mime_type || "audio/mpeg",
          }
        : (() => {
            const match = parsed.data.outputs?.find(
              (item) =>
                item.data &&
                (!item.type || item.type === "audio" || item.mime_type?.startsWith("audio/")),
            );
            return match?.data
              ? {
                  data: match.data,
                  mimeType: match.mime_type || "audio/mpeg",
                }
              : null;
          })();

    if (!outputAudio) {
      throw new HttpError(
        502,
        "Google Lyria API completed without returning audio data.",
        "LYRIA_API_EMPTY_AUDIO",
      );
    }

    return json(
      {
        interactionId: parsed.data.id,
        episodeId: input.episodeId,
        cueId: input.cueId,
        model: input.model,
        mimeType: outputAudio.mimeType,
        audioBase64: outputAudio.data,
        status: "completed",
      },
      200,
    );
  } catch (error) {
    return errorResponse(error);
  }
}
