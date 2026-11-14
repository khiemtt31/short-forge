import "server-only";
import { z } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError)
    return json(
      { error: error.message, ...(error.code ? { code: error.code } : {}) },
      error.status,
    );
  if (error instanceof z.ZodError)
    return json(
      {
        error: error.issues[0]?.message || "Invalid request.",
        code: "VALIDATION_ERROR",
      },
      400,
    );
  return json(
    {
      error:
        "The request could not be completed. Check the project configuration and try again.",
      code: "INTERNAL_ERROR",
    },
    500,
  );
}

export async function readJson(
  request: Request,
  maxBytes = 2 * 1024 * 1024,
): Promise<unknown> {
  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .includes("application/json")
  )
    throw new HttpError(415, "Send JSON using Content-Type: application/json.");
  if (Number(request.headers.get("content-length") || 0) > maxBytes)
    throw new HttpError(413, "The request is too large.");
  if (!request.body) throw new HttpError(400, "A JSON body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "The request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "The request body is not valid JSON.");
  }
}
