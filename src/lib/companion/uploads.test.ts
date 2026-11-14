import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createUploadServices, type PrepareResultUpload } from "./uploads";

const userId = "50000000-0000-4000-8000-000000000001";
const uploadId = "60000000-0000-4000-8000-000000000001";
const resourceId = "60000000-0000-4000-8000-000000000002";
const runId = "60000000-0000-4000-8000-000000000003";
const path = `${userId}/${uploadId}/_final.mp4`;
const row = {
  id: uploadId,
  run_id: runId,
  resource_id: resourceId,
  storage_path: path,
  mime_type: "video/mp4",
  byte_size: 20,
  expires_at: new Date(Date.now() + 7200000).toISOString(),
  finalized_at: null,
  discarded_at: null,
};
const input: PrepareResultUpload = {
  runId,
  requestId: uploadId,
  filename: "_final.mp4",
  mimeType: "video/mp4",
  size: 20,
  title: "Final Short",
};
const resource = {
  id: resourceId,
  title: input.title,
  kind: "video",
  category: "other",
  url: "",
  storagePath: path,
  filename: input.filename,
  mimeType: input.mimeType,
  size: input.size,
  notes: "Archived original",
  tags: ["production-output"],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function setup() {
  const storage = {
    createSignedUploadUrl: vi.fn(async () => ({
      data: {
        signedUrl:
          "https://project.supabase.co/storage/v1/object/upload/sign/shortforge-assets/file?token=capability",
        token: "capability",
      },
      error: null,
    })),
    info: vi.fn(async () => ({
      data: { size: 20, contentType: "video/mp4" },
      error: null,
    })),
    createSignedUrl: vi.fn(async () => ({
      data: {
        signedUrl:
          "https://project.supabase.co/storage/v1/object/sign/file?token=read",
      },
      error: null,
    })),
    remove: vi.fn(async () => ({ data: [], error: null })),
  };
  const selected = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(async () => ({
      data: row as typeof row | null,
      error: null,
    })),
  };
  selected.select.mockReturnValue(selected);
  selected.eq.mockReturnValue(selected);
  const rpc = vi.fn(async (name: string) => {
    if (name === "prepare_production_upload")
      return { data: [row], error: null };
    if (name === "discard_production_upload")
      return { data: path, error: null };
    return {
      data: { resource, revision: 7, alreadyArchived: false },
      error: null,
    };
  });
  const admin = {
    rpc,
    from: vi.fn(() => selected),
    storage: { from: vi.fn(() => storage) },
  };
  return {
    services: createUploadServices(admin as unknown as SupabaseClient, userId),
    storage,
    selected,
    rpc,
    admin,
  };
}

describe("bound production upload service", () => {
  it("creates a run-bound idempotency ticket before delegating an exact private path", async () => {
    const { services, rpc, storage } = setup();
    const prepared = await services.prepare(input);
    expect(rpc).toHaveBeenCalledWith(
      "prepare_production_upload",
      expect.objectContaining({
        p_user_id: userId,
        p_run_id: runId,
        p_id: uploadId,
        p_mime_type: "video/mp4",
        p_byte_size: 20,
        p_kind: "video",
        p_storage_path: expect.stringMatching(
          new RegExp(`^${userId}/[a-f0-9-]+/_final.mp4$`),
        ),
      }),
    );
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith(path, {
      upsert: false,
    });
    expect(prepared).toMatchObject({
      uploadId,
      resourceId,
      path,
      mimeType: input.mimeType,
      size: 20,
    });
  });
  it("does not mint a capability for an unowned run or a conflicting upload request", async () => {
    const { services, rpc, storage } = setup();
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "UPLOAD_REQUEST_CONFLICT" },
    } as never);
    await expect(services.prepare(input)).rejects.toThrow("different file");
    expect(storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });
  it("binds finalize lookups to the verified owner and rejects nonexistent uploads", async () => {
    const { services, selected, rpc, storage } = setup();
    selected.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(services.finalize(uploadId)).rejects.toThrow(
      "does not belong",
    );
    expect(selected.eq).toHaveBeenCalledWith("user_id", userId);
    expect(selected.eq).toHaveBeenCalledWith("id", uploadId);
    expect(rpc).not.toHaveBeenCalled();
    expect(storage.info).not.toHaveBeenCalled();
  });
  it("never attaches a resource before the real bytes are present and match prepared metadata", async () => {
    const missing = setup();
    missing.storage.info.mockResolvedValueOnce({
      data: null,
      error: new Error("Missing object"),
    } as never);
    await expect(missing.services.finalize(uploadId)).rejects.toThrow(
      "not finished uploading",
    );
    expect(missing.rpc).not.toHaveBeenCalled();
    const mismatch = setup();
    mismatch.storage.info.mockResolvedValueOnce({
      data: { size: 21, contentType: "video/mp4" },
      error: null,
    });
    await expect(mismatch.services.finalize(uploadId)).rejects.toThrow(
      "does not match",
    );
    expect(mismatch.rpc).not.toHaveBeenCalled();
  });
  it("uses atomic archival instead of read-modify-write of a potentially stale workspace", async () => {
    const { services, rpc, storage } = setup();
    const archived = await services.finalize(uploadId);
    expect(storage.info).toHaveBeenCalledWith(path);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("finalize_production_upload", {
      p_user_id: userId,
      p_upload_id: uploadId,
    });
    expect(archived).toMatchObject({
      resource: { id: resourceId, storagePath: path },
      revision: 7,
      downloadExpiresIn: 300,
    });
  });
  it("retries an already archived upload without requiring the old upload capability", async () => {
    const { services, selected, rpc, storage } = setup();
    selected.maybeSingle.mockResolvedValueOnce({
      data: { ...row, finalized_at: new Date().toISOString() },
      error: null,
    } as never);
    rpc.mockResolvedValueOnce({
      data: { resource, revision: 9, alreadyArchived: true },
      error: null,
    } as never);
    expect((await services.finalize(uploadId)).alreadyArchived).toBe(true);
    expect(storage.info).not.toHaveBeenCalled();
  });
  it("does not report successful cleanup if storage deletion failed", async () => {
    const { services, rpc, storage } = setup();
    storage.remove.mockResolvedValueOnce({
      data: null,
      error: new Error("Unavailable"),
    } as never);
    await expect(services.discard(uploadId)).rejects.toThrow("Retry discard");
    expect(rpc).toHaveBeenCalledWith("discard_production_upload", {
      p_user_id: userId,
      p_upload_id: uploadId,
    });
    expect(storage.remove).toHaveBeenCalledWith([path]);
  });
});
