import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { uploadPreparedFile } from "../../../companion/skills/videlity-production/scripts/upload-result.mjs";

let directory: string;
let filename: string;
const origin = "https://project.supabase.co";
const path = "owner/upload/final.mp4";
const ticket = {
  signedUrl: `${origin}/storage/v1/object/upload/sign/shortforge-assets/${path}?token=short-lived`,
  path,
  size: 5,
  mimeType: "video/mp4",
  expiresAt: new Date(Date.now() + 7200000).toISOString(),
  uploadId: "upload-id",
  resourceId: "resource-id",
};
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "videlity-uploader-"));
  filename = join(directory, "final.mp4");
  await writeFile(filename, "bytes");
});
afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("contained direct-file uploader", () => {
  it("refuses a different origin or path before reading/transferring a file", async () => {
    const fetchMock = vi.fn();
    await expect(
      uploadPreparedFile(
        filename,
        {
          ...ticket,
          signedUrl: ticket.signedUrl.replace(
            "project.supabase.co",
            "attacker.example.org",
          ),
        },
        origin,
        fetchMock,
      ),
    ).rejects.toThrow("trusted storage origin");
    await expect(
      uploadPreparedFile(
        filename,
        { ...ticket, path: "different/path.mp4" },
        origin,
        fetchMock,
      ),
    ).rejects.toThrow("prepared file path");
    await expect(
      uploadPreparedFile(
        filename,
        {
          ...ticket,
          signedUrl: ticket.signedUrl.replace(
            "shortforge-assets",
            "videlity-assets",
          ),
        },
        origin,
        fetchMock,
      ),
    ).rejects.toThrow("prepared file path");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("refuses expired tickets and changed files before issuing any network request", async () => {
    const fetchMock = vi.fn();
    await expect(
      uploadPreparedFile(
        filename,
        { ...ticket, expiresAt: "2000-01-01T00:00:00.000Z" },
        origin,
        fetchMock,
      ),
    ).rejects.toThrow("expired");
    await expect(
      uploadPreparedFile(filename, { ...ticket, size: 6 }, origin, fetchMock),
    ).rejects.toThrow("byte size");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("streams only to the pinned signed endpoint and reports transfer separately from archival", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    const response = await uploadPreparedFile(
      filename,
      ticket,
      origin,
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(ticket.signedUrl),
      expect.objectContaining({
        method: "PUT",
        redirect: "error",
        headers: expect.objectContaining({
          "Content-Length": "5",
          "Content-Type": "video/mp4",
          "x-upsert": "false",
        }),
      }),
    );
    expect(response).toMatchObject({
      uploaded: true,
      resourceId: ticket.resourceId,
      next: expect.stringContaining("finalize_result_upload"),
    });
    expect(JSON.stringify(response)).not.toContain("short-lived");
  });
});
