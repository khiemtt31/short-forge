import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/server/http";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  readWorkspace: vi.fn(),
  claimAssetDeletion: vi.fn(),
  releaseAssetDeletion: vi.fn(),
  createSignedUploadUrl: vi.fn(),
  createSignedUrl: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/server/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/auth")>()),
  requireOwner: mocks.requireOwner,
}));

vi.mock("@/lib/server/repository", () => ({
  readWorkspace: mocks.readWorkspace,
  claimAssetDeletion: mocks.claimAssetDeletion,
  releaseAssetDeletion: mocks.releaseAssetDeletion,
}));

import { DELETE, GET, POST } from "./route";

const origin = "https://videlity.example.org";
const ownerId = "50000000-0000-4000-8000-000000000001";
const otherId = "50000000-0000-4000-8000-000000000002";
const ownerPath = `${ownerId}/60000000-0000-4000-8000-000000000001/clip.mp4`;

function makeClient() {
  return {
    storage: {
      from: vi.fn(() => ({
        createSignedUploadUrl: mocks.createSignedUploadUrl,
        createSignedUrl: mocks.createSignedUrl,
        remove: mocks.remove,
      })),
    },
  };
}

function postRequest(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/assets`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });
}

function deleteRequest(body: unknown, requestOrigin = origin) {
  return new Request(`${origin}/api/assets`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubEnv("OWNER_EMAIL", "owner@example.org");

  mocks.requireOwner.mockResolvedValue({
    user: { id: ownerId },
    client: makeClient(),
  });
  mocks.createSignedUploadUrl.mockResolvedValue({
    data: { token: "upload-token", signedUrl: "https://project.supabase.co/upload" },
    error: null,
  });
  mocks.createSignedUrl.mockResolvedValue({
    data: { signedUrl: "https://project.supabase.co/download" },
    error: null,
  });
  mocks.readWorkspace.mockResolvedValue({
    state: { resources: [{ id: "res-1", storagePath: ownerPath }] },
  });
  mocks.claimAssetDeletion.mockResolvedValue(undefined);
  mocks.releaseAssetDeletion.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue({ data: [{ name: ownerPath }], error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/assets", () => {
  it("rejects cross-origin POST and DELETE before owner checks", async () => {
    const postRes = await POST(
      postRequest(
        { filename: "clip.mp4", mimeType: "video/mp4", size: 1024 },
        "https://attacker.example.org",
      ),
    );
    expect(postRes.status).toBe(403);

    const delRes = await DELETE(
      deleteRequest({ path: ownerPath }, "https://attacker.example.org"),
    );
    expect(delRes.status).toBe(403);
    expect(mocks.requireOwner).not.toHaveBeenCalled();
    expect(mocks.claimAssetDeletion).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests on POST, GET, and DELETE", async () => {
    mocks.requireOwner.mockRejectedValue(
      new HttpError(401, "Sign in to continue.", "UNAUTHENTICATED"),
    );
    expect(
      (
        await POST(
          postRequest({
            filename: "clip.mp4",
            mimeType: "video/mp4",
            size: 1024,
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await GET(
          new Request(`${origin}/api/assets?path=${encodeURIComponent(ownerPath)}`),
        )
      ).status,
    ).toBe(401);
    expect((await DELETE(deleteRequest({ path: ownerPath }))).status).toBe(401);
  });

  it("issues a signed upload URL for valid owner uploads and rejects invalid MIME types", async () => {
    const bad = await POST(
      postRequest({
        filename: "payload.exe",
        mimeType: "application/x-msdownload",
        size: 1024,
      }),
    );
    expect(bad.status).toBe(400);

    const ok = await POST(
      postRequest({ filename: "clip.mp4", mimeType: "video/mp4", size: 1024 }),
    );
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as { path: string; token: string };
    expect(body.path.startsWith(`${ownerId}/`)).toBe(true);
    expect(body.token).toBe("upload-token");
  });

  it("enforces owner path and workspace attachment on GET", async () => {
    const foreignPath = `${otherId}/60000000-0000-4000-8000-000000000001/clip.mp4`;
    expect(
      (
        await GET(
          new Request(`${origin}/api/assets?path=${encodeURIComponent(foreignPath)}`),
        )
      ).status,
    ).toBe(403);

    mocks.readWorkspace.mockResolvedValue({ state: { resources: [] } });
    expect(
      (
        await GET(
          new Request(`${origin}/api/assets?path=${encodeURIComponent(ownerPath)}`),
        )
      ).status,
    ).toBe(404);

    mocks.readWorkspace.mockResolvedValue({
      state: { resources: [{ id: "res-1", storagePath: ownerPath }] },
    });
    const ok = await GET(
      new Request(`${origin}/api/assets?path=${encodeURIComponent(ownerPath)}`),
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      url: "https://project.supabase.co/download",
      expiresIn: 300,
    });
  });

  it("claims deletion before storage removal and keeps claim when storage removal succeeds", async () => {
    const order: string[] = [];
    mocks.claimAssetDeletion.mockImplementation(async () => {
      order.push("claim");
    });
    mocks.remove.mockImplementation(async () => {
      order.push("remove");
      return { data: [{ name: ownerPath }], error: null };
    });

    const response = await DELETE(deleteRequest({ path: ownerPath }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(order).toEqual(["claim", "remove"]);
    expect(mocks.claimAssetDeletion).toHaveBeenCalledWith(
      expect.anything(),
      ownerId,
      ownerPath,
    );
    expect(mocks.remove).toHaveBeenCalledWith([ownerPath]);
    expect(mocks.releaseAssetDeletion).not.toHaveBeenCalled();
  });

  it("returns 409 and skips storage removal when the asset is still referenced", async () => {
    mocks.claimAssetDeletion.mockRejectedValue(
      new HttpError(409, "Remove the resource first.", "ASSET_REFERENCED"),
    );

    const response = await DELETE(deleteRequest({ path: ownerPath }));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "ASSET_REFERENCED" });
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.releaseAssetDeletion).not.toHaveBeenCalled();
  });

  it("releases the deletion claim if storage removal returns an error so retry remains possible", async () => {
    mocks.remove.mockResolvedValue({
      data: null,
      error: { message: "Storage service timeout" },
    });

    const failed = await DELETE(deleteRequest({ path: ownerPath }));
    expect(failed.status).toBe(503);
    expect(mocks.releaseAssetDeletion).toHaveBeenCalledWith(
      expect.anything(),
      ownerId,
      ownerPath,
    );

    // Retry succeeds cleanly once the claim was released.
    mocks.remove.mockResolvedValue({ data: [{ name: ownerPath }], error: null });
    const retried = await DELETE(deleteRequest({ path: ownerPath }));
    expect(retried.status).toBe(200);
  });

  it("releases the deletion claim if storage removal rejects", async () => {
    mocks.remove.mockRejectedValue(new Error("Network disconnect"));

    const failed = await DELETE(deleteRequest({ path: ownerPath }));
    expect(failed.status).toBe(503);
    expect(mocks.releaseAssetDeletion).toHaveBeenCalledWith(
      expect.anything(),
      ownerId,
      ownerPath,
    );
  });

  it("rejects non-owner or traversal paths before claiming deletion", async () => {
    const foreignPath = `${otherId}/60000000-0000-4000-8000-000000000001/clip.mp4`;
    expect((await DELETE(deleteRequest({ path: foreignPath }))).status).toBe(403);
    expect(
      (
        await DELETE(
          deleteRequest({
            path: `${ownerId}/60000000-0000-4000-8000-000000000001/../clip.mp4`,
          }),
        )
      ).status,
    ).toBe(403);
    expect((await DELETE(deleteRequest({ path: "" }))).status).toBe(400);
    expect(mocks.claimAssetDeletion).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
