import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "@/lib/server/http";

const mocks = vi.hoisted(() => ({
  requireOwner: vi.fn(),
  readWorkspace: vi.fn(),
  signed: vi.fn(),
}));
vi.mock("@/lib/server/auth", () => ({ requireOwner: mocks.requireOwner }));
vi.mock("@/lib/server/repository", () => ({
  readWorkspace: mocks.readWorkspace,
}));
import { GET } from "./route";

const ownerId = "50000000-0000-4000-8000-000000000001";
const resourceId = "70000000-0000-4000-8000-000000000001";
const path = `${ownerId}/60000000-0000-4000-8000-000000000001/short.mp4`;
const request = () =>
  GET(
    new Request(`https://studio.example.org/api/resources/${resourceId}/open`),
    { params: Promise.resolve({ id: resourceId }) },
  );
beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireOwner.mockResolvedValue({
    user: { id: ownerId },
    client: { storage: { from: () => ({ createSignedUrl: mocks.signed }) } },
  });
  mocks.readWorkspace.mockResolvedValue({
    state: { resources: [{ id: resourceId, storagePath: path }] },
  });
  mocks.signed.mockResolvedValue({
    data: {
      signedUrl:
        "https://project.supabase.co/storage/v1/object/sign/shortforge-assets/short.mp4?token=temporary",
    },
    error: null,
  });
});

describe("durable resource opening", () => {
  it("checks owner authorization before reading a private resource", async () => {
    mocks.requireOwner.mockRejectedValue(
      new HttpError(401, "Sign in to your workspace."),
    );
    expect((await request()).status).toBe(401);
    expect(mocks.readWorkspace).not.toHaveBeenCalled();
  });
  it("renews a temporary signed link on each owner-authorized click", async () => {
    const response = await request();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toContain(
      "https://project.supabase.co/",
    );
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(mocks.signed).toHaveBeenCalledWith(path, 300);
  });
  it("does not issue a link for a deleted or another owner's resource", async () => {
    mocks.readWorkspace.mockResolvedValue({ state: { resources: [] } });
    expect((await request()).status).toBe(404);
    expect(mocks.signed).not.toHaveBeenCalled();
    mocks.readWorkspace.mockResolvedValue({
      state: {
        resources: [{ id: resourceId, storagePath: `another-owner/${path}` }],
      },
    });
    expect((await request()).status).toBe(403);
    expect(mocks.signed).not.toHaveBeenCalled();
  });
});
