import { z } from "zod";

// Stable cloud identity from the original release; do not rename existing files.
export const ASSET_BUCKET = "shortforge-assets";
export const MAX_ASSET_BYTES = 100 * 1024 * 1024;
export const allowedAssetMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  "application/x-subrip",
  "text/vtt",
] as const;
export const uploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  mimeType: z.enum(allowedAssetMimeTypes),
  size: z.number().int().min(1).max(MAX_ASSET_BYTES),
});

export function isOwnerStoragePath(path: string, userId: string): boolean {
  const segments = path.split("/");
  return (
    segments.length === 3 &&
    segments[0] === userId &&
    /^[0-9a-f-]{36}$/i.test(segments[1]) &&
    /^[a-zA-Z0-9._-]{1,200}$/.test(segments[2]) &&
    !segments[2].startsWith(".") &&
    !path.includes("..")
  );
}

export function makeStoragePath(userId: string, filename: string): string {
  const safeName =
    filename
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .replace(/^\.+/, "")
      .replace(/\.{2,}/g, ".")
      .slice(-180) || "asset";
  return `${userId}/${crypto.randomUUID()}/${safeName}`;
}
