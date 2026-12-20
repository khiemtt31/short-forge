#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createDaemonServer, DEFAULT_ALLOWED_ORIGINS } from "./server.mjs";

const DEFAULT_PORT = 47821;

function expandHome(inputPath) {
  if (inputPath === "~") return os.homedir();
  if (inputPath.startsWith("~/")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function parseDaemonCliArgs(argv) {
  let port = DEFAULT_PORT;
  let rootDir = path.join(os.homedir(), "VidelityWorkspace");
  let ffmpegBin = "ffmpeg";
  let ffprobeBin = "ffprobe";
  const appUrls = [];
  let rotateToken = false;
  let help = false;

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--rotate-token") {
      rotateToken = true;
    } else if (arg.startsWith("--port=")) {
      const parsed = Number(arg.slice(7));
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error(`Invalid --port value: ${arg.slice(7)}`);
      }
      port = parsed;
    } else if (arg.startsWith("--root=")) {
      const raw = arg.slice(7).trim();
      if (!raw) throw new Error("--root requires a non-empty directory path.");
      rootDir = path.resolve(expandHome(raw));
    } else if (arg.startsWith("--ffmpeg=")) {
      const raw = arg.slice(9).trim();
      if (!raw) throw new Error("--ffmpeg requires a binary path.");
      ffmpegBin = raw;
    } else if (arg.startsWith("--ffprobe=")) {
      const raw = arg.slice(10).trim();
      if (!raw) throw new Error("--ffprobe requires a binary path.");
      ffprobeBin = raw;
    } else if (arg.startsWith("--app-url=")) {
      const raw = arg.slice(10).trim();
      if (!raw) throw new Error("--app-url requires an http(s) origin URL.");
      let parsed;
      try {
        parsed = new URL(raw);
      } catch {
        throw new Error(`Invalid --app-url value: ${raw}`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`Invalid --app-url protocol: ${raw}`);
      }
      appUrls.push(parsed.origin);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { port, rootDir, ffmpegBin, ffprobeBin, appUrls, rotateToken, help };
}

export async function ensurePairingToken({
  stateDir = path.join(os.homedir(), ".videlity-daemon"),
  rotate = false,
} = {}) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700).catch(() => {});
  const tokenPath = path.join(stateDir, "token");

  if (!rotate) {
    try {
      const existing = (await readFile(tokenPath, "utf8")).trim();
      if (/^[0-9a-f]{64}$/i.test(existing)) {
        await chmod(tokenPath, 0o600);
        return { token: existing, tokenPath };
      }
    } catch (error) {
      if (!(error && typeof error === "object" && error.code === "ENOENT")) {
        throw error;
      }
    }
  }

  const token = randomBytes(32).toString("hex");
  await writeFile(tokenPath, `${token}\n`, { encoding: "utf8", mode: 0o600 });
  await chmod(tokenPath, 0o600);
  return { token, tokenPath };
}

export async function ensureWorkspaceStructure(rootDir) {
  await mkdir(rootDir, { recursive: true });
  const canonicalRoot = await realpath(rootDir);
  await Promise.all([
    mkdir(path.join(canonicalRoot, "shared-bins"), { recursive: true }),
    mkdir(path.join(canonicalRoot, "episodes"), { recursive: true }),
    mkdir(path.join(canonicalRoot, ".videlity"), { recursive: true }),
  ]);
  return canonicalRoot;
}

async function main() {
  const options = parseDaemonCliArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      [
        "Videlity Local Companion Daemon",
        "",
        "Usage: node daemon/cli.mjs [options]",
        `  --port=<port>      Loopback port (default: ${DEFAULT_PORT})`,
        "  --root=<dir>       Workspace root directory (default: ~/VidelityWorkspace)",
        "  --ffmpeg=<path>    FFmpeg executable path (default: ffmpeg)",
        "  --ffprobe=<path>   FFprobe executable path (default: ffprobe)",
        "  --app-url=<origin> Allow an additional Studio web origin (repeatable)",
        "  --rotate-token     Generate a new pairing token",
        "  --help             Show this help message",
      ].join("\n"),
    );
    return;
  }

  const canonicalRoot = await ensureWorkspaceStructure(options.rootDir);
  const { token, tokenPath } = await ensurePairingToken({
    rotate: options.rotateToken,
  });
  const server = createDaemonServer({
    rootDir: canonicalRoot,
    token,
    ffmpegBin: options.ffmpegBin,
    ffprobeBin: options.ffprobeBin,
    ...(options.appUrls.length > 0
      ? {
          allowedOrigins: [
            ...DEFAULT_ALLOWED_ORIGINS,
            ...(process.env.VIDELITY_APP_URL
              ? [process.env.VIDELITY_APP_URL]
              : []),
            ...(process.env.NEXT_PUBLIC_APP_URL
              ? [process.env.NEXT_PUBLIC_APP_URL]
              : []),
            ...options.appUrls,
          ],
        }
      : {}),
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  const activePort =
    address && typeof address === "object" ? address.port : options.port;
  console.log(
    [
      "Videlity Local Companion Daemon listening on loopback only.",
      `URL: http://127.0.0.1:${activePort}`,
      `Workspace root: ${canonicalRoot}`,
      `Token file (0600): ${tokenPath}`,
      `Pairing token: ${token}`,
    ].join("\n"),
  );

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
