import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { IncomingMessage, ServerResponse, type Server } from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import {
  buildCapCutManifest,
  createEpisode,
  type Resource,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import { createDaemonServer } from "../../../daemon/server.mjs";
import {
  ensurePairingToken,
  ensureWorkspaceStructure,
  parseDaemonCliArgs,
} from "../../../daemon/cli.mjs";

const execFileAsync = promisify(execFile);

let rootDir: string;
let outsideDir: string;
let server: Server;
const token = randomBytes(32).toString("hex");
const episodeId = "30000000-0000-4000-8000-000000000001";

async function dispatchRequest(
  targetServer: Server,
  requestPath: string,
  init: RequestInit = {},
): Promise<Response> {
  const socket = new PassThrough() as unknown as Socket;
  const req = new IncomingMessage(socket);
  req.method = (init.method || "GET").toUpperCase();
  req.url = requestPath;
  const normalizedHeaders: Record<string, string> = {};
  if (init.headers) {
    const rawHeaders = new Headers(init.headers);
    rawHeaders.forEach((value, key) => {
      normalizedHeaders[key.toLowerCase()] = value;
    });
  }
  req.headers = normalizedHeaders;

  if (typeof init.body === "string") {
    req.push(Buffer.from(init.body, "utf8"));
  } else if (init.body instanceof Uint8Array) {
    req.push(Buffer.from(init.body));
  }
  req.push(null);

  const res = new ServerResponse(req);
  const capturedHeaders = new Headers();
  const chunks: Buffer[] = [];
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = ((statusCode: number, ...args: unknown[]) => {
    const maybeHeaders = typeof args[0] === "string" ? args[1] : args[0];
    if (maybeHeaders && typeof maybeHeaders === "object") {
      for (const [key, value] of Object.entries(
        maybeHeaders as Record<string, string | string[] | undefined>,
      )) {
        if (value !== undefined) {
          capturedHeaders.set(
            key,
            Array.isArray(value) ? value.join(", ") : String(value),
          );
        }
      }
    }
    return origWriteHead(statusCode, ...(args as []));
  }) as ServerResponse["writeHead"];

  res.write = ((
    chunk: string | Uint8Array,
    encodingOrCb?: BufferEncoding | (() => void),
    cb?: () => void,
  ) => {
    const encoding = typeof encodingOrCb === "string" ? encodingOrCb : "utf8";
    chunks.push(
      Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as string, encoding),
    );
    if (typeof encodingOrCb === "function") encodingOrCb();
    else if (cb) cb();
    return true;
  }) as ServerResponse["write"];

  return new Promise<Response>((resolve, reject) => {
    res.on("error", reject);
    res.end = ((
      chunk?: string | Uint8Array | (() => void),
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void,
    ) => {
      if (chunk && typeof chunk !== "function") {
        const encoding =
          typeof encodingOrCb === "string" ? encodingOrCb : "utf8";
        chunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk as string, encoding),
        );
      }
      if (typeof chunk === "function") chunk();
      else if (typeof encodingOrCb === "function") encodingOrCb();
      else if (cb) cb();

      for (const [key, value] of Object.entries(res.getHeaders())) {
        if (value !== undefined && !capturedHeaders.has(key)) {
          capturedHeaders.set(
            key,
            Array.isArray(value) ? value.join(", ") : String(value),
          );
        }
      }
      const body = Buffer.concat(chunks);
      const status = res.statusCode || 200;
      const responseBody = status === 204 || status === 304 ? null : body;
      resolve(new Response(responseBody, { status, headers: capturedHeaders }));
      return res;
    }) as ServerResponse["end"];

    targetServer.emit("request", req, res);
  });
}

async function pollJobUntilDone(
  targetServer: Server,
  jobId: string,
  timeoutMs = 15000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await dispatchRequest(
      targetServer,
      `/jobs/${encodeURIComponent(jobId)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(res.status).toBe(200);
    const { job } = (await res.json()) as {
      job: {
        id: string;
        kind: string;
        status: string;
        progress: number;
        message: string;
        outputRelativePath?: string;
        thumbnailRelativePath?: string;
        error?: string;
      };
    };
    if (["completed", "failed", "cancelled"].includes(job.status)) {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw new Error(`Timed out polling daemon job ${jobId}`);
}

beforeAll(async () => {
  rootDir = await mkdtemp(path.join(tmpdir(), "videlity-daemon-root-"));
  outsideDir = await mkdtemp(path.join(tmpdir(), "videlity-daemon-outside-"));
  await ensureWorkspaceStructure(rootDir);
  await mkdir(path.join(rootDir, "shared-bins", "broll"), { recursive: true });
  await mkdir(path.join(rootDir, "episodes", episodeId, "takes"), {
    recursive: true,
  });
  await writeFile(path.join(outsideDir, "secret.txt"), "top-secret-outside");
  await writeFile(
    path.join(rootDir, "shared-bins", "broll", "notes.txt"),
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  );

  // Create a real 1-second synthetic lavfi testsrc MP4 video for ffprobe/ffmpeg tests.
  await execFileAsync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc=duration=1:size=320x180:rate=30",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    path.join(rootDir, "shared-bins", "broll", "testsrc.mp4"),
  ]);

  // Create symlinks attempting to escape rootDir.
  await symlink(
    path.join(outsideDir, "secret.txt"),
    path.join(rootDir, "shared-bins", "broll", "escape-file.txt"),
  );
  await symlink(
    outsideDir,
    path.join(rootDir, "shared-bins", "escape-dir"),
  );

  server = createDaemonServer({ rootDir, token });
});

afterAll(async () => {
  const activeServer = server as Server | undefined;
  if (activeServer) {
    await new Promise<void>((resolve) => {
      activeServer.close(() => resolve());
    });
  }
  if (rootDir) await rm(rootDir, { recursive: true, force: true });
  if (outsideDir) await rm(outsideDir, { recursive: true, force: true });
});

describe("Local Companion Daemon security, jail, and media workflows", () => {
  it("binds strictly to 127.0.0.1 when listening", async () => {
    const listener = createDaemonServer({ rootDir, token });
    try {
      await new Promise<void>((resolve) => {
        listener.listen(0, "127.0.0.1", () => resolve());
      });
      const address = listener.address();
      expect(address).toMatchObject({ address: "127.0.0.1" });
    } finally {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
  });

  it("enforces origin allowlist, PNA preflight headers, and pairing bearer authentication", async () => {
    for (const badOrigin of ["https://evil.example.org", "null"]) {
      const preflight = await dispatchRequest(server, "/workspace", {
        method: "OPTIONS",
        headers: {
          Origin: badOrigin,
          "Access-Control-Request-Private-Network": "true",
        },
      });
      expect(preflight.status).toBe(403);
      expect(preflight.headers.get("access-control-allow-origin")).toBeNull();

      const healthRejected = await dispatchRequest(server, "/health", {
        headers: { Origin: badOrigin },
      });
      expect(healthRejected.status).toBe(403);
    }

    const preflightOk = await dispatchRequest(server, "/workspace", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost:3000",
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    expect(preflightOk.status).toBe(204);
    expect(preflightOk.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:3000",
    );
    expect(
      preflightOk.headers.get("access-control-allow-private-network"),
    ).toBe("true");
    expect(preflightOk.headers.get("access-control-allow-methods")).toContain(
      "PUT",
    );

    const defaultRemoteRejected = await dispatchRequest(server, "/health", {
      headers: { Origin: "https://videlity.vercel.app" },
    });
    expect(defaultRemoteRejected.status).toBe(403);

    const malformedUrl = await dispatchRequest(server, "//[::1", {
      headers: { Origin: "http://localhost:3000" },
    });
    expect(malformedUrl.status).toBe(400);

    const prevVidelityUrl = process.env.VIDELITY_APP_URL;
    process.env.VIDELITY_APP_URL = "https://videlity.vercel.app";
    const remoteEnabledServer = createDaemonServer({ rootDir, token });
    try {
      const unauthHealth = await dispatchRequest(
        remoteEnabledServer,
        "/health",
        {
          headers: { Origin: "https://videlity.vercel.app" },
        },
      );
      expect(unauthHealth.status).toBe(200);
      expect(await unauthHealth.json()).toEqual({
        ok: true,
        requiresPairing: true,
        rootDir: null,
        ffmpegAvailable: false,
        ffprobeAvailable: false,
      });
    } finally {
      await new Promise<void>((resolve) =>
        remoteEnabledServer.close(() => resolve()),
      );
      if (prevVidelityUrl === undefined) {
        delete process.env.VIDELITY_APP_URL;
      } else {
        process.env.VIDELITY_APP_URL = prevVidelityUrl;
      }
    }

    const badHealth = await dispatchRequest(server, "/health", {
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(badHealth.status).toBe(401);

    const noTokenWorkspace = await dispatchRequest(server, "/workspace", {
      headers: { Origin: "http://localhost:3000" },
    });
    expect(noTokenWorkspace.status).toBe(401);

    const serverNoToken = await dispatchRequest(server, "/media/list");
    expect(serverNoToken.status).toBe(401);

    const authedHealth = await dispatchRequest(server, "/health", {
      headers: {
        Origin: "http://localhost:3000",
        Authorization: `Bearer ${token}`,
      },
    });
    expect(authedHealth.status).toBe(200);
    const healthJson = await authedHealth.json();
    expect(healthJson).toMatchObject({
      ok: true,
      requiresPairing: false,
      ffmpegAvailable: true,
      ffprobeAvailable: true,
    });
    expect(healthJson.rootDir).toBeTruthy();
  });

  it("blocks path traversal and symlink escapes across indexing, streaming, jobs, and listing", async () => {
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    for (const badPath of [
      "../secret.txt",
      "shared-bins/../../secret.txt",
      "/etc/passwd",
      "shared-bins/broll/escape-file.txt",
      "shared-bins/escape-dir/secret.txt",
      "shared-bins\0evil.mp4",
    ]) {
      const indexRes = await dispatchRequest(server, "/media/index", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ relativePath: badPath }),
      });
      expect(indexRes.status).toBe(403);

      const streamRes = await dispatchRequest(
        server,
        `/media/stream?path=${encodeURIComponent(badPath)}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      expect(streamRes.status).toBe(403);
    }

    const listRes = await dispatchRequest(server, "/media/list", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      files: { relativePath: string; size: number; modifiedAt: string }[];
    };
    const listedPaths = listBody.files.map((item) => item.relativePath);
    expect(listedPaths).toContain("shared-bins/broll/testsrc.mp4");
    expect(listedPaths).toContain("shared-bins/broll/notes.txt");
    expect(listedPaths).not.toContain("shared-bins/broll/escape-file.txt");
    expect(listedPaths.some((item) => item.includes("secret.txt"))).toBe(false);
  });

  it("reads and writes .videlity/workspace.json and sync-state.json atomically", async () => {
    const missing = await dispatchRequest(server, "/workspace", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(missing.status).toBe(404);

    const workspace = createWorkspace();
    const episode = createEpisode("Synced local episode");
    workspace.episodes = [episode];

    const putRes = await dispatchRequest(server, "/workspace", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        state: workspace,
        baseRevision: 12,
        dirtyLocal: true,
      }),
    });
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toMatchObject({
      saved: true,
      baseRevision: 12,
      dirtyLocal: true,
    });

    const getRes = await dispatchRequest(server, "/workspace", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(getRes.status).toBe(200);
    const body = await getRes.json();
    expect(body).toMatchObject({
      state: { episodes: [{ title: "Synced local episode" }] },
      baseRevision: 12,
      dirtyLocal: true,
    });

    const onDiskWorkspace = JSON.parse(
      await readFile(path.join(rootDir, ".videlity", "workspace.json"), "utf8"),
    );
    const onDiskSync = JSON.parse(
      await readFile(path.join(rootDir, ".videlity", "sync-state.json"), "utf8"),
    );
    expect(onDiskWorkspace.episodes[0].title).toBe("Synced local episode");
    expect(onDiskSync.baseRevision).toBe(12);
    expect(onDiskSync.dirtyLocal).toBe(true);
  });

  it("supports HTTP 206 byte-range streaming and 416 unsatisfiable ranges", async () => {
    const fullStat = await stat(
      path.join(rootDir, "shared-bins", "broll", "notes.txt"),
    );
    const partial = await dispatchRequest(
      server,
      `/media/stream?path=${encodeURIComponent("shared-bins/broll/notes.txt")}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Range: "bytes=10-19",
        },
      },
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("accept-ranges")).toBe("bytes");
    expect(partial.headers.get("content-range")).toBe(
      `bytes 10-19/${fullStat.size}`,
    );
    expect(partial.headers.get("content-type")).toBe("text/plain");
    expect(await partial.text()).toBe("ABCDEFGHIJ");

    const mp4Stream = await dispatchRequest(
      server,
      `/media/stream?path=${encodeURIComponent("shared-bins/broll/testsrc.mp4")}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Range: "bytes=0-15",
        },
      },
    );
    expect(mp4Stream.status).toBe(206);
    expect(mp4Stream.headers.get("content-type")).toBe("video/mp4");
    expect((await mp4Stream.arrayBuffer()).byteLength).toBe(16);

    const outOfRange = await dispatchRequest(
      server,
      `/media/stream?path=${encodeURIComponent("shared-bins/broll/notes.txt")}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Range: "bytes=99999-100000",
        },
      },
    );
    expect(outOfRange.status).toBe(416);
    expect(outOfRange.headers.get("content-range")).toBe(
      `bytes */${fullStat.size}`,
    );
  });

  it("indexes real synthetic MP4 media with ffprobe and handles non-AV or missing ffprobe gracefully", async () => {
    const res = await dispatchRequest(server, "/media/index", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ relativePath: "shared-bins/broll/testsrc.mp4" }),
    });
    expect(res.status).toBe(200);
    const info = await res.json();
    expect(info).toMatchObject({
      relativePath: "shared-bins/broll/testsrc.mp4",
      resolution: "320x180",
      fps: 30,
      mimeType: "video/mp4",
    });
    expect(info.size).toBeGreaterThan(0);
    expect(info.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(info.durationMs).toBeGreaterThanOrEqual(900);
    expect(info.durationMs).toBeLessThanOrEqual(1100);

    const textRes = await dispatchRequest(server, "/media/index", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ relativePath: "shared-bins/broll/notes.txt" }),
    });
    expect(textRes.status).toBe(200);
    const textInfo = await textRes.json();
    expect(textInfo.mimeType).toBe("text/plain");
    expect(textInfo.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(textInfo.durationMs).toBeUndefined();

    const noProbe = createDaemonServer({
      rootDir,
      token,
      ffprobeBin: "nonexistent-ffprobe-bin",
    });
    try {
      const degraded = await dispatchRequest(noProbe, "/media/index", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ relativePath: "shared-bins/broll/testsrc.mp4" }),
      });
      expect(degraded.status).toBe(200);
      const degradedInfo = await degraded.json();
      expect(degradedInfo.checksumSha256).toBe(info.checksumSha256);
      expect(degradedInfo.durationMs).toBeUndefined();
    } finally {
      await new Promise<void>((resolve) => noProbe.close(() => resolve()));
    }
  });

  it("renders proxy + thumbnail and trimmed rough-cut preview MP4 via real FFmpeg", async () => {
    const proxyStart = await dispatchRequest(server, "/jobs/proxy", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        episodeId,
        relativePath: "shared-bins/broll/testsrc.mp4",
      }),
    });
    expect(proxyStart.status).toBe(202);
    const { job: startedProxy } = await proxyStart.json();
    expect(startedProxy.kind).toBe("proxy");

    const finishedProxy = await pollJobUntilDone(server, startedProxy.id);
    expect(finishedProxy.status).toBe("completed");
    expect(finishedProxy.progress).toBe(100);
    expect(finishedProxy.outputRelativePath).toMatch(
      new RegExp(`^episodes/${episodeId}/proxies/.*-proxy\\.mp4$`),
    );
    expect(finishedProxy.thumbnailRelativePath).toMatch(
      new RegExp(`^episodes/${episodeId}/proxies/.*-thumb\\.jpg$`),
    );

    const proxyStat = await stat(
      path.join(rootDir, finishedProxy.outputRelativePath!),
    );
    const thumbStat = await stat(
      path.join(rootDir, finishedProxy.thumbnailRelativePath!),
    );
    expect(proxyStat.size).toBeGreaterThan(0);
    expect(thumbStat.size).toBeGreaterThan(0);

    const roughCutStart = await dispatchRequest(
      server,
      "/jobs/render-rough-cut",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          episodeId,
          outputName: "preview-cut.mp4",
          clips: [
            {
              relativePath: "shared-bins/broll/testsrc.mp4",
              inMs: 0,
              outMs: 400,
            },
            {
              relativePath: "shared-bins/broll/testsrc.mp4",
              inMs: 400,
              outMs: 900,
            },
          ],
        }),
      },
    );
    expect(roughCutStart.status).toBe(202);
    const { job: startedCut } = await roughCutStart.json();
    expect(startedCut.kind).toBe("rough_cut");

    const finishedCut = await pollJobUntilDone(server, startedCut.id);
    expect(finishedCut.status).toBe("completed");
    expect(finishedCut.outputRelativePath).toBe(
      `episodes/${episodeId}/rough-cut/preview-cut.mp4`,
    );

    const probeCut = await dispatchRequest(server, "/media/index", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        relativePath: finishedCut.outputRelativePath,
      }),
    });
    expect(probeCut.status).toBe(200);
    const cutInfo = await probeCut.json();
    expect(cutInfo.resolution).toBe("320x180");
    expect(cutInfo.durationMs).toBeGreaterThanOrEqual(700);
    expect(cutInfo.durationMs).toBeLessThanOrEqual(1100);
  });

  it("cancels an active FFmpeg job and terminates its child process", async () => {
    const fakeBinDir = await mkdtemp(path.join(tmpdir(), "videlity-fake-bin-"));
    const slowFfmpeg = path.join(fakeBinDir, "slow-ffmpeg.mjs");
    await writeFile(
      slowFfmpeg,
      "#!/usr/bin/env node\nsetTimeout(() => process.exit(0), 30000);\n",
      "utf8",
    );
    await chmod(slowFfmpeg, 0o755);

    const slowDaemon = createDaemonServer({
      rootDir,
      token,
      ffmpegBin: slowFfmpeg,
    });
    try {
      const started = await dispatchRequest(slowDaemon, "/jobs/proxy", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          episodeId,
          relativePath: "shared-bins/broll/testsrc.mp4",
        }),
      });
      expect(started.status).toBe(202);
      const { job } = await started.json();

      await new Promise((resolve) => setTimeout(resolve, 60));
      const cancelRes = await dispatchRequest(
        slowDaemon,
        `/jobs/${encodeURIComponent(job.id)}/cancel`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      expect(cancelRes.status).toBe(200);
      const { job: cancelled } = await cancelRes.json();
      expect(cancelled.status).toBe("cancelled");

      const polled = await pollJobUntilDone(slowDaemon, job.id);
      expect(polled.status).toBe("cancelled");
    } finally {
      await new Promise<void>((resolve) => slowDaemon.close(() => resolve()));
      await rm(fakeBinDir, { recursive: true, force: true });
    }
  });

  it("exports a 5-folder CapCut handoff package with local assets, SRT, EDL, brief, and manifest", async () => {
    const workspace = createWorkspace();
    const episode = createEpisode("Gravity Experiment");
    episode.id = episodeId;
    episode.beats[0].dialogue = "What if Earth lost gravity for one second?";

    const localVideoId = "60000000-0000-4000-8000-000000000021";
    const missingLocalId = "60000000-0000-4000-8000-000000000022";
    const cloudOnlyId = "60000000-0000-4000-8000-000000000023";
    const now = "2026-11-26T00:00:00.000Z";

    const resources: Resource[] = [
      {
        id: localVideoId,
        title: "Testsrc B-roll",
        kind: "video",
        category: "other",
        binCategory: "broll",
        url: "",
        localRelativePath: "shared-bins/broll/testsrc.mp4",
        filename: "testsrc.mp4",
        notes: "",
        tags: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: missingLocalId,
        title: "Missing local audio",
        kind: "audio",
        category: "sfx",
        binCategory: "sfx",
        url: "",
        localRelativePath: "shared-bins/sfx/missing-whoosh.wav",
        filename: "missing-whoosh.wav",
        notes: "",
        tags: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: cloudOnlyId,
        title: "Cloud reference",
        kind: "image",
        category: "character",
        url: "https://cdn.example.org/ref.png",
        notes: "",
        tags: [],
        createdAt: now,
        updatedAt: now,
      },
    ];
    workspace.resources = resources;
    episode.resourceIds = [localVideoId, missingLocalId, cloudOnlyId];
    episode.roughCut = {
      clips: [
        {
          id: "70000000-0000-4000-8000-000000000031",
          label: "Intro B-roll",
          track: "video",
          beatId: episode.beats[0].id,
          resourceId: localVideoId,
          inMs: 0,
          outMs: 900,
          timelineStartMs: 0,
          volume: 1,
        },
      ],
      captions: [
        {
          id: "70000000-0000-4000-8000-000000000032",
          startMs: 0,
          endMs: 900,
          text: "Gravity vanishes!",
        },
      ],
    };
    workspace.episodes = [episode];

    const manifest = buildCapCutManifest(episode, workspace);
    const exportRes = await dispatchRequest(server, "/jobs/export-capcut", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ episodeId, manifest }),
    });
    expect(exportRes.status).toBe(200);
    const result = (await exportRes.json()) as {
      exportRelativePath: string;
      copiedFiles: string[];
      missingFiles: { title: string; reason: string }[];
    };

    expect(result.exportRelativePath).toMatch(
      new RegExp(`^episodes/${episodeId}/exports/capcut-`),
    );
    expect(result.copiedFiles).toEqual(["02_B-Roll_and_Overlays/001_testsrc.mp4"]);
    expect(result.missingFiles).toHaveLength(2);

    const exportDir = path.join(rootDir, result.exportRelativePath);
    for (const folder of [
      "01_A-Roll_and_AI_Takes",
      "02_B-Roll_and_Overlays",
      "03_Voiceover_and_Dialogue",
      "04_SFX_and_Music",
      "05_Captions_and_Script",
    ]) {
      expect((await stat(path.join(exportDir, folder))).isDirectory()).toBe(
        true,
      );
    }

    const copiedStat = await stat(
      path.join(exportDir, "02_B-Roll_and_Overlays", "001_testsrc.mp4"),
    );
    expect(copiedStat.size).toBeGreaterThan(0);

    const srt = await readFile(
      path.join(exportDir, "05_Captions_and_Script", "subtitles.srt"),
      "utf8",
    );
    expect(srt).toContain("Gravity vanishes!");

    const brief = await readFile(
      path.join(exportDir, "05_Captions_and_Script", "production-brief.md"),
      "utf8",
    );
    expect(brief).toContain("Gravity Experiment");

    const edl = await readFile(path.join(exportDir, "timeline.edl"), "utf8");
    expect(edl).toContain("FROM CLIP NAME: Intro B-roll");

    const writtenManifest = JSON.parse(
      await readFile(
        path.join(exportDir, "videlity-capcut-manifest.json"),
        "utf8",
      ),
    );
    expect(writtenManifest.episodeId).toBe(episodeId);
    expect(writtenManifest.copiedFiles).toEqual(result.copiedFiles);

    const badManifest = {
      ...manifest,
      assets: [
        {
          folder: "01_A-Roll_and_AI_Takes",
          targetName: "001_escape.txt",
          localRelativePath: "../secret.txt",
          title: "Escape",
        },
      ],
    };
    const badExport = await dispatchRequest(server, "/jobs/export-capcut", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ episodeId, manifest: badManifest }),
    });
    expect(badExport.status).toBe(403);
  });

  it("terminates cleanly on symlink directory loops and renders audio-only plus mixed rough cuts", async () => {
    await mkdir(path.join(rootDir, "shared-bins", "sfx"), { recursive: true });
    const wavPath = path.join(rootDir, "shared-bins", "sfx", "tone.wav");
    await execFileAsync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      wavPath,
    ]);

    const cycleLink = path.join(rootDir, "shared-bins", "broll", "loop-parent");
    await symlink(path.join(rootDir, "shared-bins", "broll"), cycleLink);
    try {
      const listRes = await dispatchRequest(server, "/media/list", {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(listRes.status).toBe(200);
      const { files } = (await listRes.json()) as {
        files: Array<{ relativePath: string }>;
      };
      expect(
        files.some((f) => f.relativePath === "shared-bins/broll/testsrc.mp4"),
      ).toBe(true);
      expect(files.some((f) => f.relativePath === "shared-bins/sfx/tone.wav")).toBe(
        true,
      );
    } finally {
      await rm(cycleLink, { force: true });
    }

    const mixedStart = await dispatchRequest(server, "/jobs/render-rough-cut", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        episodeId,
        outputName: "mixed-audio-cut.mp4",
        clips: [
          {
            relativePath: "shared-bins/broll/testsrc.mp4",
            inMs: 0,
            outMs: 500,
            track: "video",
            volume: 1,
          },
          {
            relativePath: "shared-bins/sfx/tone.wav",
            inMs: 0,
            outMs: 500,
            track: "audio",
            volume: 0.5,
          },
        ],
      }),
    });
    expect(mixedStart.status).toBe(202);
    const { job: mixedJob } = await mixedStart.json();
    const mixedDone = await pollJobUntilDone(server, mixedJob.id);
    expect(mixedDone.status).toBe("completed");

    const audioOnlyStart = await dispatchRequest(
      server,
      "/jobs/render-rough-cut",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          episodeId,
          outputName: "audio-only-cut.mp4",
          clips: [
            {
              relativePath: "shared-bins/sfx/tone.wav",
              inMs: 0,
              outMs: 400,
              track: "audio",
              volume: 0.75,
            },
          ],
        }),
      },
    );
    expect(audioOnlyStart.status).toBe(202);
    const { job: audioJob } = await audioOnlyStart.json();
    const audioDone = await pollJobUntilDone(server, audioJob.id);
    expect(audioDone.status).toBe("completed");
  });

  it("parses CLI arguments and persists 0600 pairing tokens safely", async () => {
    const parsed = parseDaemonCliArgs([
      "--port=47999",
      "--root=/tmp/videlity-test",
      "--app-url=https://videlity.vercel.app",
    ]);
    expect(parsed).toMatchObject({
      port: 47999,
      rootDir: path.resolve("/tmp/videlity-test"),
      appUrls: ["https://videlity.vercel.app"],
    });
    expect(() => parseDaemonCliArgs(["--port=70000"])).toThrow();
    expect(() => parseDaemonCliArgs(["--app-url=ftp://bad"])).toThrow();
    expect(() => parseDaemonCliArgs(["--unknown"])).toThrow();

    const stateDir = await mkdtemp(path.join(tmpdir(), "videlity-token-state-"));
    try {
      const first = await ensurePairingToken({ stateDir });
      expect(first.token).toMatch(/^[0-9a-f]{64}$/);
      const fileMode = (await stat(first.tokenPath)).mode & 0o777;
      expect(fileMode).toBe(0o600);

      const second = await ensurePairingToken({ stateDir });
      expect(second.token).toBe(first.token);

      const rotated = await ensurePairingToken({ stateDir, rotate: true });
      expect(rotated.token).toMatch(/^[0-9a-f]{64}$/);
      expect(rotated.token).not.toBe(first.token);
    } finally {
      await rm(stateDir, { recursive: true, force: true });
    }
  });
});
