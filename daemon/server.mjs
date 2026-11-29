import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { constants as fsConstants, createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3100",
];

const CAPCUT_FOLDERS = [
  "01_A-Roll_and_AI_Takes",
  "02_B-Roll_and_Overlays",
  "03_Voiceover_and_Dialogue",
  "04_SFX_and_Music",
  "05_Captions_and_Script",
];

const CAPCUT_ASSET_FOLDERS = new Set(CAPCUT_FOLDERS.slice(0, 4));

const MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".aac": "audio/aac",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".srt": "application/x-subrip",
  ".vtt": "text/vtt",
  ".json": "application/json",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".edl": "text/plain",
};

class DaemonError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function buildAllowedOriginSet(allowedOrigins) {
  const candidates = allowedOrigins ?? [
    ...DEFAULT_ALLOWED_ORIGINS,
    ...(process.env.VIDELITY_APP_URL ? [process.env.VIDELITY_APP_URL] : []),
    ...(process.env.NEXT_PUBLIC_APP_URL
      ? [process.env.NEXT_PUBLIC_APP_URL]
      : []),
  ];
  const set = new Set();
  for (const item of candidates) {
    if (typeof item !== "string" || !item.trim()) continue;
    try {
      const parsed = new URL(item.trim());
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        set.add(parsed.origin);
      }
    } catch {
      /* Ignore invalid configured origin entries. */
    }
  }
  return set;
}

function parseOriginHeader(headerValue) {
  if (headerValue === undefined) return { present: false, origin: null };
  if (typeof headerValue !== "string" || !headerValue) {
    return { present: true, origin: null };
  }
  try {
    const parsed = new URL(headerValue);
    if (parsed.origin !== headerValue) return { present: true, origin: null };
    return { present: true, origin: parsed.origin };
  } catch {
    return { present: true, origin: null };
  }
}

function extractBearerToken(headerValue) {
  if (typeof headerValue !== "string") return null;
  const match = /^Bearer ([^\s,]+)$/i.exec(headerValue.trim());
  return match ? match[1] : null;
}

function sha256Digest(value) {
  return createHash("sha256").update(String(value), "utf8").digest();
}

function isTokenMatch(candidate, expectedDigest) {
  if (!candidate) return false;
  return timingSafeEqual(sha256Digest(candidate), expectedDigest);
}

function mimeTypeFromPath(filePath) {
  return MIME_BY_EXT[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function toPosixRelative(canonicalRoot, targetPath) {
  return path.relative(canonicalRoot, targetPath).split(path.sep).join("/");
}

function isInsideOrEqual(canonicalRoot, targetPath) {
  const rel = path.relative(canonicalRoot, targetPath);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function isStrictlyInside(canonicalRoot, targetPath) {
  const rel = path.relative(canonicalRoot, targetPath);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function validateRelativeInput(relativePath) {
  if (typeof relativePath !== "string" || !relativePath.trim() || relativePath.length > 1024) {
    throw new DaemonError(403, "Invalid workspace-relative path.");
  }
  if (
    relativePath.includes("\0") ||
    relativePath.includes("\r") ||
    relativePath.includes("\n") ||
    relativePath.includes("\\") ||
    relativePath.startsWith("/") ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    throw new DaemonError(403, "Path escapes workspace root.");
  }
  const segments = relativePath.split("/");
  if (segments.some((segment) => segment === "..")) {
    throw new DaemonError(403, "Path traversal is not allowed.");
  }
}

function validateSafeSegment(value, label) {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9._-]{1,260}$/.test(value) ||
    value === "." ||
    value === ".." ||
    value.startsWith(".")
  ) {
    throw new DaemonError(400, `Invalid ${label}.`);
  }
  return value;
}

async function assertExistingAncestorsInRoot(canonicalRoot, targetAbsPath) {
  let current = targetAbsPath;
  while (true) {
    try {
      const resolved = await realpath(current);
      if (!isInsideOrEqual(canonicalRoot, resolved)) {
        throw new DaemonError(403, "Path escapes workspace root.");
      }
      return;
    } catch (error) {
      if (error instanceof DaemonError) throw error;
      if (error && typeof error === "object" && error.code === "ENOENT") {
        // If a dangling symlink exists at current, reject immediately.
        try {
          const linkInfo = await lstat(current);
          if (linkInfo.isSymbolicLink()) {
            throw new DaemonError(403, "Symlink escapes workspace root.");
          }
        } catch (lstatError) {
          if (lstatError instanceof DaemonError) throw lstatError;
        }
        const parent = path.dirname(current);
        if (parent === current) {
          throw new DaemonError(403, "Path escapes workspace root.");
        }
        current = parent;
        continue;
      }
      throw new DaemonError(403, "Unable to verify workspace path.");
    }
  }
}

async function resolveJailedExistingFile(canonicalRoot, relativePath) {
  validateRelativeInput(relativePath);
  const candidate = path.resolve(canonicalRoot, relativePath);
  if (!isStrictlyInside(canonicalRoot, candidate)) {
    throw new DaemonError(403, "Path escapes workspace root.");
  }
  await assertExistingAncestorsInRoot(canonicalRoot, candidate);
  let linkStat;
  try {
    linkStat = await lstat(candidate);
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      throw new DaemonError(404, "File not found in workspace.");
    }
    throw new DaemonError(403, "Unable to access requested path.");
  }
  let realTarget;
  try {
    realTarget = await realpath(candidate);
  } catch {
    throw new DaemonError(403, "Symlink target cannot be resolved inside workspace.");
  }
  if (!isStrictlyInside(canonicalRoot, realTarget)) {
    throw new DaemonError(403, "Symlink escapes workspace root.");
  }
  if (linkStat.isSymbolicLink()) {
    const targetStat = await stat(realTarget);
    if (!targetStat.isFile()) {
      throw new DaemonError(400, "Expected a regular file path.");
    }
  } else if (!linkStat.isFile()) {
    throw new DaemonError(400, "Expected a regular file path.");
  }
  return realTarget;
}

async function ensureJailedDir(canonicalRoot, relativeDir) {
  validateRelativeInput(relativeDir);
  const candidate = path.resolve(canonicalRoot, relativeDir);
  if (!isStrictlyInside(canonicalRoot, candidate)) {
    throw new DaemonError(403, "Directory escapes workspace root.");
  }
  await assertExistingAncestorsInRoot(canonicalRoot, candidate);
  await mkdir(candidate, { recursive: true });
  const realDir = await realpath(candidate);
  if (!isStrictlyInside(canonicalRoot, realDir)) {
    throw new DaemonError(403, "Directory escapes workspace root.");
  }
  return realDir;
}

async function assertWritableJailedFile(canonicalRoot, absFilePath) {
  if (!isStrictlyInside(canonicalRoot, absFilePath)) {
    throw new DaemonError(403, "File escapes workspace root.");
  }
  await assertExistingAncestorsInRoot(canonicalRoot, absFilePath);
  try {
    const info = await lstat(absFilePath);
    if (info.isSymbolicLink()) {
      const realTarget = await realpath(absFilePath).catch(() => null);
      if (!realTarget || !isStrictlyInside(canonicalRoot, realTarget)) {
        throw new DaemonError(403, "Symlink escapes workspace root.");
      }
      throw new DaemonError(403, "Refusing to overwrite symlink target.");
    }
  } catch (error) {
    if (error instanceof DaemonError) throw error;
    if (!(error && typeof error === "object" && error.code === "ENOENT")) {
      throw new DaemonError(403, "Unable to verify target file path.");
    }
  }
}

async function writeFileAtomic(canonicalRoot, targetPath, content) {
  await assertWritableJailedFile(canonicalRoot, targetPath);
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(dir, `.tmp-${randomUUID()}`);
  try {
    await writeFile(tmpPath, content, "utf8");
    await rename(tmpPath, targetPath);
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function computeFileSha256(filePath) {
  const hash = createHash("sha256");
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
  return hash.digest("hex");
}

async function checkBinaryAvailable(binPath) {
  try {
    await execFileAsync(binPath, ["-version"], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

function parseFrameRate(rawRate) {
  if (typeof rawRate !== "string" || !rawRate.includes("/")) return undefined;
  const [numStr, denStr] = rawRate.split("/");
  const num = Number(numStr);
  const den = Number(denStr);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
    return undefined;
  }
  return Math.round((num / den) * 1000) / 1000;
}

async function probeMedia(ffprobeBin, realPath) {
  try {
    const { stdout } = await execFileAsync(
      ffprobeBin,
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        realPath,
      ],
      { timeout: 15000, maxBuffer: 2 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout);
    const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
    const video = streams.find((stream) => stream?.codec_type === "video");
    const audio = streams.find((stream) => stream?.codec_type === "audio");
    const rawDuration =
      Number(parsed?.format?.duration) ||
      Number(video?.duration) ||
      Number(audio?.duration);
    const durationMs =
      Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.round(rawDuration * 1000)
        : undefined;
    const width = Number(video?.width);
    const height = Number(video?.height);
    const resolution =
      Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0
        ? `${width}x${height}`
        : undefined;
    const fps =
      parseFrameRate(video?.avg_frame_rate) ?? parseFrameRate(video?.r_frame_rate);
    return {
      durationMs,
      resolution,
      fps,
      hasAudio: Boolean(audio),
      width: Number.isInteger(width) && width > 0 ? width : undefined,
      height: Number.isInteger(height) && height > 0 ? height : undefined,
    };
  } catch {
    return {
      durationMs: undefined,
      resolution: undefined,
      fps: undefined,
      hasAudio: false,
      width: undefined,
      height: undefined,
    };
  }
}

async function readJsonBody(req, maxBytes = 16 * 1024 * 1024) {
  const contentLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new DaemonError(413, "Request payload exceeds limit.");
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new DaemonError(413, "Request payload exceeds limit.");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new DaemonError(400, "Invalid JSON request body.");
  }
}

function sendJson(res, status, payload, corsOrigin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (corsOrigin) {
    headers["Access-Control-Allow-Origin"] = corsOrigin;
    headers.Vary = "Origin";
    headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Private-Network"] = "true";
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(payload));
}

function serializeJob(record) {
  return {
    id: record.id,
    kind: record.kind,
    status: record.status,
    progress: record.progress,
    message: record.message,
    ...(record.outputRelativePath
      ? { outputRelativePath: record.outputRelativePath }
      : {}),
    ...(record.thumbnailRelativePath
      ? { thumbnailRelativePath: record.thumbnailRelativePath }
      : {}),
    ...(record.error ? { error: record.error } : {}),
  };
}

function runChildProcess(bin, args, onSpawn, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderrTail = "";
    onSpawn(child);
    child.stderr.on("data", (chunk) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-2000);
    });
    child.on("error", (error) => {
      reject(error);
    });
    child.on("close", (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            stderrTail.trim() ||
              `FFmpeg exited with status ${code ?? signal ?? "unknown"}.`,
          ),
        );
      }
    });
  });
}

async function listMediaArea(canonicalRoot, areaName, results) {
  const areaCandidate = path.join(canonicalRoot, areaName);
  let realArea;
  try {
    realArea = await realpath(areaCandidate);
  } catch {
    return;
  }
  if (!isStrictlyInside(canonicalRoot, realArea)) return;

  const visitedDirs = new Set([realArea]);

  async function walk(currentDir) {
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(
      () => [],
    );
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const entryPath = path.join(currentDir, entry.name);
      let resolvedEntry;
      try {
        resolvedEntry = await realpath(entryPath);
      } catch {
        continue;
      }
      if (!isStrictlyInside(canonicalRoot, resolvedEntry)) continue;
      const entryStat = await stat(resolvedEntry).catch(() => null);
      if (!entryStat) continue;
      if (entryStat.isDirectory()) {
        if (visitedDirs.has(resolvedEntry)) continue;
        visitedDirs.add(resolvedEntry);
        await walk(resolvedEntry);
      } else if (entryStat.isFile()) {
        results.push({
          relativePath: toPosixRelative(canonicalRoot, resolvedEntry),
          size: entryStat.size,
          modifiedAt: entryStat.mtime.toISOString(),
          mimeType: mimeTypeFromPath(resolvedEntry),
        });
      }
    }
  }

  await walk(realArea);
}

function parseByteRange(rangeHeader, totalSize) {
  if (typeof rangeHeader !== "string" || !rangeHeader.startsWith("bytes=")) {
    return null;
  }
  const spec = rangeHeader.slice(6).trim();
  if (!spec || spec.includes(",")) return { invalid: true };
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) return { invalid: true };
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return { invalid: true };
  if (totalSize === 0) return { invalid: true };

  let start;
  let end;
  if (!startStr) {
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Number(endStr) : totalSize - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end)) return { invalid: true };
    if (start < 0 || start >= totalSize || end < start) return { invalid: true };
    if (end >= totalSize) end = totalSize - 1;
  }
  return { invalid: false, start, end };
}

function evenDimension(value, maxDim) {
  const clamped = Math.min(value, maxDim);
  const even = clamped % 2 === 0 ? clamped : clamped - 1;
  return Math.max(2, even);
}

/**
 * Create the loopback Local Companion Daemon HTTP server.
 * Security relies on loopback binding, origin allowlisting, pairing bearer auth,
 * and canonical realpath jailing inside rootDir.
 *
 * @param {{
 *   rootDir: string;
 *   token: string;
 *   allowedOrigins?: string[];
 *   ffmpegBin?: string;
 *   ffprobeBin?: string;
 * }} options
 */
export function createDaemonServer({
  rootDir,
  token,
  allowedOrigins = undefined,
  ffmpegBin = "ffmpeg",
  ffprobeBin = "ffprobe",
}) {
  if (typeof rootDir !== "string" || !rootDir.trim()) {
    throw new Error("Local Companion Daemon requires a workspace rootDir.");
  }
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Local Companion Daemon requires a non-empty pairing token.");
  }
  const expectedTokenDigest = sha256Digest(token.trim());
  const allowedOriginSet = buildAllowedOriginSet(allowedOrigins);
  const jobs = new Map();

  const getCanonicalRoot = async () => {
    try {
      return await realpath(rootDir);
    } catch {
      throw new DaemonError(
        503,
        "Workspace root directory is unavailable or has not been initialized.",
      );
    }
  };

  function killJobChild(record) {
    if (record.child && !record.child.killed) {
      record.child.kill("SIGTERM");
      const timer = setTimeout(() => {
        if (record.child && !record.child.killed) {
          record.child.kill("SIGKILL");
        }
      }, 2000);
      timer.unref?.();
    }
  }

  async function runProxyJob(record, canonicalRoot, realInput, realProxyOut, realThumbOut) {
    try {
      if (record.cancelled) return;
      record.status = "running";
      record.progress = 15;
      record.message = "Transcoding H.264 edit proxy and thumbnail...";
      await runChildProcess(
        ffmpegBin,
        [
          "-y",
          "-i",
          realInput,
          "-vf",
          "scale='min(960,iw)':-2",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "24",
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "+faststart",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          realProxyOut,
          "-frames:v",
          "1",
          "-vf",
          "scale='min(480,iw)':-2",
          "-q:v",
          "4",
          realThumbOut,
        ],
        (child) => {
          record.child = child;
          if (record.cancelled) killJobChild(record);
        },
        canonicalRoot,
      );
      if (record.cancelled) {
        await rm(realProxyOut, { force: true }).catch(() => {});
        await rm(realThumbOut, { force: true }).catch(() => {});
        return;
      }
      record.child = null;
      record.status = "completed";
      record.progress = 100;
      record.message = "Proxy and thumbnail generated.";
    } catch (error) {
      record.child = null;
      if (record.cancelled) {
        await rm(realProxyOut, { force: true }).catch(() => {});
        await rm(realThumbOut, { force: true }).catch(() => {});
        return;
      }
      record.status = "failed";
      record.message = "Proxy generation failed.";
      record.error =
        error instanceof Error ? error.message.slice(0, 500) : "FFmpeg error.";
    }
  }

  async function runRoughCutJob(record, canonicalRoot, resolvedClips, realOutput) {
    const tempDir = path.join(path.dirname(realOutput), `.tmp-${record.id}`);
    try {
      await assertWritableJailedFile(canonicalRoot, tempDir);
      await mkdir(tempDir, { recursive: true });
      const probes = await Promise.all(
        resolvedClips.map((clip) => probeMedia(ffprobeBin, clip.realPath)),
      );
      if (record.cancelled) return;

      const clipHasVideo = resolvedClips.map((clip, idx) =>
        Boolean(
          probes[idx].width &&
            probes[idx].height &&
            clip.track !== "audio",
        ),
      );
      const hasAnyAudio = probes.some((info) => info.hasAudio);
      const firstVideoIndex = clipHasVideo.findIndex(Boolean);
      const firstDimensions =
        firstVideoIndex >= 0 ? probes[firstVideoIndex] : undefined;
      const targetWidth = evenDimension(firstDimensions?.width ?? 1280, 1280);
      const targetHeight = evenDimension(firstDimensions?.height ?? 720, 720);
      const vf = `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`;

      record.status = "running";
      record.progress = 10;
      record.message = `Trimming ${resolvedClips.length} clip(s)...`;

      const segmentNames = [];
      for (let index = 0; index < resolvedClips.length; index++) {
        if (record.cancelled) return;
        const clip = resolvedClips[index];
        const info = probes[index];
        const hasVideo = clipHasVideo[index];
        const segName = `seg-${String(index).padStart(3, "0")}.mp4`;
        const segPath = path.join(tempDir, segName);
        const startSec = (clip.inMs / 1000).toFixed(3);
        const durationSec = ((clip.outMs - clip.inMs) / 1000).toFixed(3);

        const args = ["-y", "-ss", startSec, "-t", durationSec, "-i", clip.realPath];
        let nextInputIdx = 1;
        let videoMap = "0:v:0";
        let usedLavfi = false;
        if (!hasVideo) {
          args.push(
            "-f",
            "lavfi",
            "-t",
            durationSec,
            "-i",
            `color=c=black:s=${targetWidth}x${targetHeight}:r=30`,
          );
          videoMap = `${nextInputIdx}:v:0`;
          nextInputIdx += 1;
          usedLavfi = true;
        }
        let audioMap = null;
        if (hasAnyAudio) {
          if (info.hasAudio) {
            audioMap = "0:a:0";
          } else {
            args.push(
              "-f",
              "lavfi",
              "-t",
              durationSec,
              "-i",
              "anullsrc=channel_layout=stereo:sample_rate=48000",
            );
            audioMap = `${nextInputIdx}:a:0`;
            nextInputIdx += 1;
            usedLavfi = true;
          }
        }
        args.push(
          "-vf",
          vf,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
          "-pix_fmt",
          "yuv420p",
        );
        if (hasAnyAudio && audioMap) {
          args.push("-map", videoMap, "-map", audioMap);
          if (usedLavfi) {
            args.push("-shortest");
          }
          if (
            info.hasAudio &&
            typeof clip.volume === "number" &&
            Math.abs(clip.volume - 1) > 0.001
          ) {
            args.push("-af", `volume=${clip.volume.toFixed(3)}`);
          }
          args.push("-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "128k");
        } else {
          args.push("-map", videoMap, "-an");
        }
        args.push(segPath);

        await runChildProcess(
          ffmpegBin,
          args,
          (child) => {
            record.child = child;
            if (record.cancelled) killJobChild(record);
          },
          tempDir,
        );
        record.child = null;
        segmentNames.push(segName);
        record.progress = Math.min(
          85,
          10 + Math.round(((index + 1) / resolvedClips.length) * 70),
        );
      }

      if (record.cancelled) return;
      record.message = "Concatenating rough cut preview...";
      const concatListPath = path.join(tempDir, "concat-list.txt");
      const concatLines = segmentNames
        .map((name) => `file '${name.replace(/'/g, "'\\''")}'`)
        .join("\n");
      await writeFile(concatListPath, `${concatLines}\n`, "utf8");

      await runChildProcess(
        ffmpegBin,
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatListPath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          realOutput,
        ],
        (child) => {
          record.child = child;
          if (record.cancelled) killJobChild(record);
        },
        tempDir,
      );
      if (record.cancelled) {
        await rm(realOutput, { force: true }).catch(() => {});
        return;
      }
      record.child = null;
      record.status = "completed";
      record.progress = 100;
      record.message = "Rough cut rendered.";
    } catch (error) {
      record.child = null;
      if (record.cancelled) {
        await rm(realOutput, { force: true }).catch(() => {});
        return;
      }
      record.status = "failed";
      record.message = "Rough-cut render failed.";
      record.error =
        error instanceof Error ? error.message.slice(0, 500) : "FFmpeg error.";
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const server = createServer(async (req, res) => {
    const { present: hasOrigin, origin: parsedOrigin } = parseOriginHeader(
      req.headers.origin,
    );
    const allowedOrigin =
      hasOrigin && parsedOrigin && allowedOriginSet.has(parsedOrigin)
        ? parsedOrigin
        : null;

    if (hasOrigin && !allowedOrigin) {
      sendJson(res, 403, { error: "Origin not allowed." }, null);
      return;
    }

    const method = (req.method || "GET").toUpperCase();
    const bearer = extractBearerToken(req.headers.authorization);
    const hasAuthHeader = req.headers.authorization !== undefined;
    const isAuthed = Boolean(bearer && isTokenMatch(bearer, expectedTokenDigest));

    if (method === "OPTIONS") {
      if (!hasOrigin && !isAuthed) {
        sendJson(res, 401, { error: "Pairing bearer token required." }, null);
        return;
      }
      res.writeHead(204, {
        ...(allowedOrigin
          ? {
              "Access-Control-Allow-Origin": allowedOrigin,
              Vary: "Origin",
            }
          : {}),
        "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Private-Network": "true",
        "Access-Control-Max-Age": "600",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end();
      return;
    }

    try {
      let reqUrl;
      try {
        reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      } catch {
        throw new DaemonError(400, "Malformed request URL.");
      }
      const pathname = reqUrl.pathname;

      if (method === "GET" && pathname === "/health") {
        if (hasAuthHeader && !isAuthed) {
          sendJson(res, 401, { error: "Invalid pairing token." }, allowedOrigin);
          return;
        }
        if (!isAuthed) {
          sendJson(
            res,
            200,
            {
              ok: true,
              requiresPairing: true,
              rootDir: null,
              ffmpegAvailable: false,
              ffprobeAvailable: false,
            },
            allowedOrigin,
          );
          return;
        }
        const canonicalRoot = await getCanonicalRoot();
        const [ffmpegAvailable, ffprobeAvailable] = await Promise.all([
          checkBinaryAvailable(ffmpegBin),
          checkBinaryAvailable(ffprobeBin),
        ]);
        sendJson(
          res,
          200,
          {
            ok: true,
            requiresPairing: false,
            rootDir: canonicalRoot,
            ffmpegAvailable,
            ffprobeAvailable,
          },
          allowedOrigin,
        );
        return;
      }

      // Every other endpoint requires a valid Bearer pairing token.
      if (!isAuthed) {
        sendJson(res, 401, { error: "Unauthorized. Pair with the daemon token." }, allowedOrigin);
        return;
      }

      const canonicalRoot = await getCanonicalRoot();

      if (method === "GET" && pathname === "/workspace") {
        const workspacePath = path.join(canonicalRoot, ".videlity", "workspace.json");
        const syncStatePath = path.join(canonicalRoot, ".videlity", "sync-state.json");
        let realWorkspacePath;
        try {
          realWorkspacePath = await resolveJailedExistingFile(
            canonicalRoot,
            ".videlity/workspace.json",
          );
        } catch (error) {
          if (error instanceof DaemonError && error.status === 404) {
            sendJson(
              res,
              404,
              { error: "No local workspace snapshot saved yet." },
              allowedOrigin,
            );
            return;
          }
          throw error;
        }
        const stateRaw = await readFile(realWorkspacePath, "utf8");
        const state = JSON.parse(stateRaw);
        const fileStat = await stat(realWorkspacePath);
        let syncState = {
          baseRevision: 0,
          dirtyLocal: false,
          updatedAt: fileStat.mtime.toISOString(),
        };
        try {
          const realSyncPath = await resolveJailedExistingFile(
            canonicalRoot,
            ".videlity/sync-state.json",
          );
          const parsedSync = JSON.parse(await readFile(realSyncPath, "utf8"));
          if (parsedSync && typeof parsedSync === "object") {
            syncState = {
              baseRevision: Number(parsedSync.baseRevision) || 0,
              dirtyLocal: Boolean(parsedSync.dirtyLocal),
              updatedAt:
                typeof parsedSync.updatedAt === "string"
                  ? parsedSync.updatedAt
                  : syncState.updatedAt,
            };
          }
        } catch (error) {
          if (!(error instanceof DaemonError && error.status === 404)) throw error;
        }
        sendJson(
          res,
          200,
          {
            state,
            baseRevision: syncState.baseRevision,
            dirtyLocal: syncState.dirtyLocal,
            updatedAt: syncState.updatedAt,
            workspacePath: toPosixRelative(canonicalRoot, workspacePath),
            syncStatePath: toPosixRelative(canonicalRoot, syncStatePath),
          },
          allowedOrigin,
        );
        return;
      }

      if (method === "PUT" && pathname === "/workspace") {
        const body = await readJsonBody(req);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          throw new DaemonError(400, "Workspace snapshot body must be an object.");
        }
        const state = body.state ?? body.workspace;
        if (!state || typeof state !== "object" || Array.isArray(state)) {
          throw new DaemonError(400, "Workspace state object is required.");
        }
        const baseRevision = Number.isInteger(body.baseRevision)
          ? body.baseRevision
          : Number.isInteger(body.syncState?.baseRevision)
            ? body.syncState.baseRevision
            : 0;
        const dirtyLocal = Boolean(
          body.dirtyLocal ?? body.syncState?.dirtyLocal ?? false,
        );
        const updatedAt = new Date().toISOString();
        const videlityDir = await ensureJailedDir(canonicalRoot, ".videlity");
        const workspacePath = path.join(videlityDir, "workspace.json");
        const syncStatePath = path.join(videlityDir, "sync-state.json");
        await writeFileAtomic(
          canonicalRoot,
          workspacePath,
          `${JSON.stringify(state, null, 2)}\n`,
        );
        await writeFileAtomic(
          canonicalRoot,
          syncStatePath,
          `${JSON.stringify({ baseRevision, dirtyLocal, updatedAt }, null, 2)}\n`,
        );
        sendJson(
          res,
          200,
          { saved: true, baseRevision, dirtyLocal, updatedAt },
          allowedOrigin,
        );
        return;
      }

      if (method === "GET" && pathname === "/media/list") {
        const files = [];
        await listMediaArea(canonicalRoot, "shared-bins", files);
        await listMediaArea(canonicalRoot, "episodes", files);
        files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
        sendJson(res, 200, { files }, allowedOrigin);
        return;
      }

      if (method === "POST" && pathname === "/media/index") {
        const body = await readJsonBody(req, 64 * 1024);
        const realPath = await resolveJailedExistingFile(
          canonicalRoot,
          body?.relativePath,
        );
        const [fileStat, checksumSha256, probed] = await Promise.all([
          stat(realPath),
          computeFileSha256(realPath),
          probeMedia(ffprobeBin, realPath),
        ]);
        sendJson(
          res,
          200,
          {
            relativePath: toPosixRelative(canonicalRoot, realPath),
            size: fileStat.size,
            checksumSha256,
            mimeType: mimeTypeFromPath(realPath),
            ...(probed.durationMs !== undefined
              ? { durationMs: probed.durationMs }
              : {}),
            ...(probed.resolution ? { resolution: probed.resolution } : {}),
            ...(probed.fps !== undefined ? { fps: probed.fps } : {}),
          },
          allowedOrigin,
        );
        return;
      }

      if ((method === "GET" || method === "HEAD") && pathname === "/media/stream") {
        const requestedPath = reqUrl.searchParams.get("path");
        if (!requestedPath) {
          throw new DaemonError(400, "Query parameter 'path' is required.");
        }
        const realPath = await resolveJailedExistingFile(canonicalRoot, requestedPath);
        const fileStat = await stat(realPath);
        const totalSize = fileStat.size;
        const contentType = mimeTypeFromPath(realPath);
        const corsHeaders = allowedOrigin
          ? {
              "Access-Control-Allow-Origin": allowedOrigin,
              Vary: "Origin",
              "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
              "Access-Control-Allow-Headers": "Authorization, Content-Type",
              "Access-Control-Allow-Private-Network": "true",
            }
          : {};
        const rangeHeader = req.headers.range;

        if (!rangeHeader) {
          res.writeHead(200, {
            ...corsHeaders,
            "Accept-Ranges": "bytes",
            "Content-Type": contentType,
            "Content-Length": String(totalSize),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          });
          if (method === "HEAD") {
            res.end();
            return;
          }
          const stream = createReadStream(realPath);
          res.on("close", () => stream.destroy());
          stream.on("error", () => {
            if (!res.headersSent) res.writeHead(500);
            res.end();
          });
          stream.pipe(res);
          return;
        }

        const parsedRange = parseByteRange(rangeHeader, totalSize);
        if (!parsedRange || parsedRange.invalid) {
          res.writeHead(416, {
            ...corsHeaders,
            "Content-Range": `bytes */${totalSize}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end();
          return;
        }

        const { start, end } = parsedRange;
        res.writeHead(206, {
          ...corsHeaders,
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Content-Length": String(end - start + 1),
          "Content-Type": contentType,
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
        });
        if (method === "HEAD") {
          res.end();
          return;
        }
        const stream = createReadStream(realPath, { start, end });
        res.on("close", () => stream.destroy());
        stream.on("error", () => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
        stream.pipe(res);
        return;
      }

      if (method === "POST" && pathname === "/jobs/proxy") {
        const body = await readJsonBody(req, 64 * 1024);
        const episodeId = validateSafeSegment(body?.episodeId, "episodeId");
        const realInput = await resolveJailedExistingFile(
          canonicalRoot,
          body?.relativePath,
        );
        const proxiesDir = await ensureJailedDir(
          canonicalRoot,
          `episodes/${episodeId}/proxies`,
        );
        const stem =
          path
            .basename(realInput, path.extname(realInput))
            .replace(/[^a-zA-Z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 60) || "clip";
        const suffix = createHash("sha256")
          .update(toPosixRelative(canonicalRoot, realInput))
          .digest("hex")
          .slice(0, 8);
        const realProxyOut = path.join(proxiesDir, `${stem}-${suffix}-proxy.mp4`);
        const realThumbOut = path.join(proxiesDir, `${stem}-${suffix}-thumb.jpg`);
        await assertWritableJailedFile(canonicalRoot, realProxyOut);
        await assertWritableJailedFile(canonicalRoot, realThumbOut);

        const jobId = randomUUID();
        const record = {
          id: jobId,
          kind: "proxy",
          status: "queued",
          progress: 0,
          message: "Queued proxy generation...",
          outputRelativePath: toPosixRelative(canonicalRoot, realProxyOut),
          thumbnailRelativePath: toPosixRelative(canonicalRoot, realThumbOut),
          error: null,
          cancelled: false,
          child: null,
        };
        jobs.set(jobId, record);
        void runProxyJob(
          record,
          canonicalRoot,
          realInput,
          realProxyOut,
          realThumbOut,
        );
        sendJson(res, 202, { job: serializeJob(record) }, allowedOrigin);
        return;
      }

      if (method === "POST" && pathname === "/jobs/render-rough-cut") {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const episodeId = validateSafeSegment(body?.episodeId, "episodeId");
        if (!Array.isArray(body?.clips) || body.clips.length === 0 || body.clips.length > 500) {
          throw new DaemonError(400, "Provide between 1 and 500 clips to render.");
        }
        const resolvedClips = [];
        for (const clip of body.clips) {
          if (!clip || typeof clip !== "object") {
            throw new DaemonError(400, "Invalid rough-cut clip specification.");
          }
          const inMs = Number(clip.inMs);
          const outMs = Number(clip.outMs);
          if (
            !Number.isFinite(inMs) ||
            !Number.isFinite(outMs) ||
            inMs < 0 ||
            outMs <= inMs
          ) {
            throw new DaemonError(400, "Clip inMs and outMs must form a valid range.");
          }
          const track =
            clip.track === "video" ||
            clip.track === "overlay" ||
            clip.track === "audio"
              ? clip.track
              : undefined;
          let volume = 1;
          if (clip.volume !== undefined) {
            const parsedVolume = Number(clip.volume);
            if (
              !Number.isFinite(parsedVolume) ||
              parsedVolume < 0 ||
              parsedVolume > 2
            ) {
              throw new DaemonError(400, "Clip volume must be between 0 and 2.");
            }
            volume = parsedVolume;
          }
          const realPath = await resolveJailedExistingFile(
            canonicalRoot,
            clip.relativePath,
          );
          resolvedClips.push({ realPath, inMs, outMs, track, volume });
        }

        const rawOutputName =
          typeof body?.outputName === "string" && body.outputName.trim()
            ? body.outputName.trim()
            : `rough-cut-${Date.now()}.mp4`;
        const safeName = validateSafeSegment(rawOutputName, "outputName");
        const finalName = safeName.toLowerCase().endsWith(".mp4")
          ? safeName
          : `${safeName}.mp4`;
        const roughCutDir = await ensureJailedDir(
          canonicalRoot,
          `episodes/${episodeId}/rough-cut`,
        );
        const realOutput = path.join(roughCutDir, finalName);
        await assertWritableJailedFile(canonicalRoot, realOutput);

        const jobId = randomUUID();
        const record = {
          id: jobId,
          kind: "rough_cut",
          status: "queued",
          progress: 0,
          message: "Queued rough-cut render...",
          outputRelativePath: toPosixRelative(canonicalRoot, realOutput),
          thumbnailRelativePath: null,
          error: null,
          cancelled: false,
          child: null,
        };
        jobs.set(jobId, record);
        void runRoughCutJob(record, canonicalRoot, resolvedClips, realOutput);
        sendJson(res, 202, { job: serializeJob(record) }, allowedOrigin);
        return;
      }

      if (method === "POST" && pathname === "/jobs/export-capcut") {
        const body = await readJsonBody(req, 16 * 1024 * 1024);
        const episodeId = validateSafeSegment(body?.episodeId, "episodeId");
        const manifest = body?.manifest;
        if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
          throw new DaemonError(400, "CapCut export manifest object is required.");
        }

        const assets = Array.isArray(manifest.assets) ? manifest.assets : [];
        const preparedAssets = [];
        for (const asset of assets) {
          if (!asset || typeof asset !== "object") {
            throw new DaemonError(400, "Invalid asset reference in manifest.");
          }
          if (!CAPCUT_ASSET_FOLDERS.has(asset.folder)) {
            throw new DaemonError(400, `Invalid CapCut folder: ${String(asset.folder)}`);
          }
          const targetName = validateSafeSegment(asset.targetName, "targetName");
          let resolvedSource = null;
          let missingReason = null;
          if (typeof asset.localRelativePath === "string" && asset.localRelativePath) {
            try {
              resolvedSource = await resolveJailedExistingFile(
                canonicalRoot,
                asset.localRelativePath,
              );
            } catch (error) {
              if (error instanceof DaemonError && error.status === 404) {
                missingReason = `Local file not found: ${asset.localRelativePath}`;
              } else {
                throw error;
              }
            }
          } else {
            missingReason = asset.externalUrl || asset.storagePath
              ? "Cloud/external asset not downloaded to local workspace."
              : "No local file linked for this asset.";
          }
          preparedAssets.push({
            folder: asset.folder,
            targetName,
            title: typeof asset.title === "string" && asset.title ? asset.title : targetName,
            resolvedSource,
            missingReason,
          });
        }

        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const exportRelativeDir = `episodes/${episodeId}/exports/capcut-${stamp}-${randomUUID().slice(0, 6)}`;
        const exportDir = await ensureJailedDir(canonicalRoot, exportRelativeDir);
        for (const folder of CAPCUT_FOLDERS) {
          await ensureJailedDir(canonicalRoot, `${exportRelativeDir}/${folder}`);
        }

        const copiedFiles = [];
        const missingFiles = [];
        for (const item of preparedAssets) {
          if (item.resolvedSource) {
            const destPath = path.join(exportDir, item.folder, item.targetName);
            await assertWritableJailedFile(canonicalRoot, destPath);
            try {
              await copyFile(
                item.resolvedSource,
                destPath,
                fsConstants.COPYFILE_FICLONE,
              );
            } catch {
              await copyFile(item.resolvedSource, destPath);
            }
            copiedFiles.push(`${item.folder}/${item.targetName}`);
          } else {
            missingFiles.push({
              title: item.title,
              reason: item.missingReason,
            });
          }
        }

        const captionsDir = path.join(exportDir, "05_Captions_and_Script");
        await writeFileAtomic(
          canonicalRoot,
          path.join(captionsDir, "subtitles.srt"),
          typeof manifest.srt === "string" ? manifest.srt : "",
        );
        await writeFileAtomic(
          canonicalRoot,
          path.join(captionsDir, "production-brief.md"),
          typeof manifest.briefMarkdown === "string" ? manifest.briefMarkdown : "",
        );
        await writeFileAtomic(
          canonicalRoot,
          path.join(exportDir, "timeline.edl"),
          typeof manifest.edl === "string" ? manifest.edl : "",
        );
        await writeFileAtomic(
          canonicalRoot,
          path.join(exportDir, "videlity-capcut-manifest.json"),
          `${JSON.stringify(
            {
              ...manifest,
              exportedAt: new Date().toISOString(),
              copiedFiles,
              missingFiles,
            },
            null,
            2,
          )}\n`,
        );

        sendJson(
          res,
          200,
          {
            exportRelativePath: toPosixRelative(canonicalRoot, exportDir),
            copiedFiles,
            missingFiles,
          },
          allowedOrigin,
        );
        return;
      }

      const cancelMatch = /^\/jobs\/([^/]+)\/cancel$/.exec(pathname);
      if (method === "POST" && cancelMatch) {
        const jobId = decodeURIComponent(cancelMatch[1]);
        const record = jobs.get(jobId);
        if (!record) {
          sendJson(res, 404, { error: "Job not found." }, allowedOrigin);
          return;
        }
        if (record.status === "queued" || record.status === "running") {
          record.cancelled = true;
          record.status = "cancelled";
          record.message = "Job cancelled.";
          killJobChild(record);
        }
        sendJson(res, 200, { job: serializeJob(record) }, allowedOrigin);
        return;
      }

      const jobMatch = /^\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        const jobId = decodeURIComponent(jobMatch[1]);
        const record = jobs.get(jobId);
        if (!record) {
          sendJson(res, 404, { error: "Job not found." }, allowedOrigin);
          return;
        }
        sendJson(res, 200, { job: serializeJob(record) }, allowedOrigin);
        return;
      }

      sendJson(res, 404, { error: "Endpoint not found." }, allowedOrigin);
    } catch (error) {
      if (error instanceof DaemonError) {
        sendJson(res, error.status, { error: error.message }, allowedOrigin);
        return;
      }
      sendJson(
        res,
        500,
        { error: "Unexpected local daemon error." },
        allowedOrigin,
      );
    }
  });

  server.on("close", () => {
    for (const record of jobs.values()) {
      if (record.status === "queued" || record.status === "running") {
        record.cancelled = true;
        record.status = "cancelled";
        killJobChild(record);
      }
    }
  });

  return server;
}
