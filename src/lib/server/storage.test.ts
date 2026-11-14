import { describe, expect, it } from "vitest";
import {
  isOwnerStoragePath,
  makeStoragePath,
  uploadSchema,
  MAX_ASSET_BYTES,
} from "./storage";

const owner = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";

describe("private file storage boundaries", () => {
  it("keeps filenames inside a unique owner directory even with hostile names", () => {
    for (const filename of [
      "../../other/secret.mp4",
      "<script>.html",
      ".hidden",
      "My clip 🎬.mp4",
      "----.wav",
    ]) {
      const path = makeStoragePath(owner, filename);
      expect(isOwnerStoragePath(path, owner)).toBe(true);
      expect(isOwnerStoragePath(path, other)).toBe(false);
      expect(path.split("/")).toHaveLength(3);
    }
  });

  it("rejects cross-owner paths, encoded separators, hidden files, and traversal", () => {
    const valid = `${owner}/20000000-0000-4000-8000-000000000002/clip.mp4`;
    expect(isOwnerStoragePath(valid, owner)).toBe(true);
    for (const path of [
      valid.replace(owner, other),
      valid + "/extra",
      valid.replace("clip.mp4", ".."),
      valid.replace("clip.mp4", "%2e%2e%2fsecret"),
      valid.replace("clip.mp4", ".env"),
    ])
      expect(isOwnerStoragePath(path, owner)).toBe(false);
  });

  it("blocks executable/HTML uploads and oversized or empty files", () => {
    expect(
      uploadSchema.safeParse({
        filename: "clip.mp4",
        mimeType: "video/mp4",
        size: MAX_ASSET_BYTES,
      }).success,
    ).toBe(true);
    for (const input of [
      { filename: "page.html", mimeType: "text/html", size: 1 },
      { filename: "vector.svg", mimeType: "image/svg+xml", size: 1 },
      {
        filename: "clip.mp4",
        mimeType: "video/mp4",
        size: MAX_ASSET_BYTES + 1,
      },
      { filename: "clip.mp4", mimeType: "video/mp4", size: 0 },
    ])
      expect(uploadSchema.safeParse(input).success).toBe(false);
  });
});
