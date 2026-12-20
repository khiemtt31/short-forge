#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import {
  chmod,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), "..");

export const DEFAULT_WEB_PORT = 3000;
export const DEFAULT_DAEMON_PORT = 47821;
const SERVICES = ["web", "daemon"];
const MAX_LINE_BUFFER_BYTES = 64 * 1024;
const SAFE_TAIL_HOLD_CHARS = 512;

function expandHome(inputPath) {
  if (inputPath === "~") return os.homedir();
  if (inputPath.startsWith("~/")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function parsePortValue(raw, label) {
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid ${label} value: "${raw}". Expected an integer between 1 and 65535.`,
    );
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(
      `Invalid ${label} value: "${raw}". Expected an integer between 1 and 65535.`,
    );
  }
  return parsed;
}

function parsePositiveInt(raw, label) {
  const trimmed = String(raw).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid ${label} value: "${raw}". Expected a positive integer.`,
    );
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(
      `Invalid ${label} value: "${raw}". Expected a positive integer.`,
    );
  }
  return parsed;
}

function parseServiceTarget(raw, label) {
  const trimmed = String(raw).trim();
  if (trimmed !== "web" && trimmed !== "daemon") {
    throw new Error(
      `Invalid ${label} value: "${raw}". Expected "web" or "daemon".`,
    );
  }
  return trimmed;
}

export function redactSensitiveLogText(text) {
  if (typeof text !== "string" || text.length === 0) return "";
  return text
    .replace(
      /Pairing token:\s*[0-9a-fA-F]{16,}/gi,
      "Pairing token: [REDACTED - read ~/.videlity-daemon/token]",
    )
    .replace(
      /(["']?)(SUPABASE_SECRET_KEY|GEMINI_API_KEY)\1(\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"',}\]]+)/g,
      "$1$2$1$3[REDACTED]",
    )
    .replace(/\bsb_secret_[A-Za-z0-9_-]+/g, "[REDACTED_SUPABASE_SECRET]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}(?![0-9A-Za-z_-])/g, "[REDACTED_GEMINI_KEY]");
}

function findLastWhitespaceIndex(text, maxExclusive) {
  for (let i = maxExclusive - 1; i >= 0; i -= 1) {
    const ch = text[i];
    if (ch === " " || ch === "\t") {
      return i;
    }
  }
  return -1;
}

export function createRedactingLineTransform(onChunk) {
  let buffer = "";

  const flush = () => {
    if (buffer.length > 0) {
      const remaining = buffer;
      buffer = "";
      onChunk(redactSensitiveLogText(remaining));
    }
  };

  return {
    push(chunk) {
      buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
      const lastNewline = buffer.lastIndexOf("\n");
      if (lastNewline !== -1) {
        const completeLines = buffer.slice(0, lastNewline + 1);
        buffer = buffer.slice(lastNewline + 1);
        onChunk(redactSensitiveLogText(completeLines));
      }

      while (Buffer.byteLength(buffer, "utf8") >= MAX_LINE_BUFFER_BYTES) {
        const searchLimit = Math.max(0, buffer.length - SAFE_TAIL_HOLD_CHARS);
        const wsIndex = findLastWhitespaceIndex(buffer, searchLimit);
        if (wsIndex > 0) {
          const safeHead = buffer.slice(0, wsIndex + 1);
          buffer = buffer.slice(wsIndex + 1);
          onChunk(redactSensitiveLogText(safeHead));
        } else {
          const fullBlock = buffer;
          buffer = "";
          onChunk(redactSensitiveLogText(fullBlock));
          break;
        }
      }
    },
    flush,
  };
}

export function resolveStateDir(env = process.env, repoRoot = REPO_ROOT) {
  const configured = env.VIDELITY_DEV_STATE_DIR?.trim();
  return path.resolve(
    configured || path.join(repoRoot, ".artifacts", "dev"),
  );
}

export function formatUsageText() {
  return [
    "Videlity Dev Server Controller",
    "",
    "Usage:",
    "  ./dev.sh [command] [options]",
    "  node scripts/dev-ctl.mjs [command] [options]",
    "",
    "Commands:",
    "  start, run   Validate env and start Next.js dev server (default command)",
    "  stop         Stop managed dev services cleanly",
    "  restart      Stop and restart managed dev services (preserves daemon if running)",
    "  status       Show running/stopped status for web and companion daemon",
    "  logs         Print redacted service logs",
    "  help         Show this usage guide",
    "",
    "Start / Restart Options:",
    "  --port=<port>         Next.js dev port (default: $PORT or 3000)",
    "  --daemon              Also start and manage the Local Companion Daemon",
    "  --with-daemon         Alias for --daemon",
    "  --no-daemon           Disable companion daemon (useful on restart)",
    "  --daemon-port=<port>  Companion daemon port (default: 47821)",
    "  --daemon-root=<dir>   Workspace root passed to daemon/cli.mjs (--root=<dir>)",
    "  --foreground, -f      Run in foreground and stop managed services on SIGINT/SIGTERM",
    "",
    "Stop Options:",
    "  --only=<web|daemon>   Stop only the specified service (default: both)",
    "",
    "Logs Options:",
    "  --lines=<n>           Number of trailing lines to show (default: 50)",
    "  --only=<web|daemon>   Show logs for only one service",
    "  --follow, -f          Follow live log updates until interrupted",
    "",
    "General Options:",
    "  --help, -h            Show this usage guide",
  ].join("\n");
}

export function parseDevCtlArgs(argv, env = process.env) {
  if (!Array.isArray(argv)) {
    throw new Error("Expected argv array.");
  }

  if (argv[0] === "__supervisor") {
    return {
      command: "__supervisor",
      supervisor: parseSupervisorArgs(argv.slice(1)),
    };
  }

  if (argv.includes("--help") || argv.includes("-h")) {
    return {
      command: "help",
      port: DEFAULT_WEB_PORT,
      daemonPort: DEFAULT_DAEMON_PORT,
      withDaemon: false,
      noDaemon: false,
      daemonRoot: null,
      foreground: false,
      only: null,
      lines: 50,
      follow: false,
      explicitPort: false,
      explicitDaemonPort: false,
      explicitDaemonRoot: false,
    };
  }

  let command = "start";
  let rest = argv;

  if (argv.length > 0 && !argv[0].startsWith("-")) {
    const rawCommand = argv[0];
    rest = argv.slice(1);
    if (rawCommand === "start" || rawCommand === "run") {
      command = "start";
    } else if (
      rawCommand === "stop" ||
      rawCommand === "restart" ||
      rawCommand === "status" ||
      rawCommand === "logs" ||
      rawCommand === "help"
    ) {
      command = rawCommand;
    } else {
      throw new Error(
        `Unknown command: "${rawCommand}". Run "./dev.sh --help" for usage.`,
      );
    }
  }

  let port = DEFAULT_WEB_PORT;
  let daemonPort = DEFAULT_DAEMON_PORT;
  let withDaemon = false;
  let noDaemon = false;
  let daemonRoot = null;
  let foreground = false;
  let only = null;
  let lines = 50;
  let follow = false;
  let explicitPort = false;
  let explicitDaemonPort = false;
  let explicitDaemonRoot = false;

  for (const arg of rest) {
    if (command === "start" || command === "restart") {
      if (arg.startsWith("--port=")) {
        port = parsePortValue(arg.slice("--port=".length), "--port");
        explicitPort = true;
      } else if (arg === "--daemon" || arg === "--with-daemon") {
        withDaemon = true;
      } else if (arg === "--no-daemon") {
        noDaemon = true;
      } else if (arg.startsWith("--daemon-port=")) {
        daemonPort = parsePortValue(
          arg.slice("--daemon-port=".length),
          "--daemon-port",
        );
        explicitDaemonPort = true;
      } else if (arg.startsWith("--daemon-root=")) {
        const rawRoot = arg.slice("--daemon-root=".length).trim();
        if (!rawRoot) {
          throw new Error("--daemon-root requires a non-empty directory path.");
        }
        daemonRoot = path.resolve(expandHome(rawRoot));
        explicitDaemonRoot = true;
      } else if (arg === "--foreground" || arg === "-f") {
        foreground = true;
      } else {
        throw new Error(`Unknown flag for "${command}": "${arg}".`);
      }
    } else if (command === "stop") {
      if (arg.startsWith("--only=")) {
        only = parseServiceTarget(arg.slice("--only=".length), "--only");
      } else {
        throw new Error(`Unknown flag for "stop": "${arg}".`);
      }
    } else if (command === "logs") {
      if (arg.startsWith("--lines=")) {
        lines = parsePositiveInt(arg.slice("--lines=".length), "--lines");
      } else if (arg.startsWith("--only=")) {
        only = parseServiceTarget(arg.slice("--only=".length), "--only");
      } else if (arg === "--follow" || arg === "-f") {
        follow = true;
      } else {
        throw new Error(`Unknown flag for "logs": "${arg}".`);
      }
    } else {
      throw new Error(`Unknown flag for "${command}": "${arg}".`);
    }
  }

  if (
    (command === "start" || command === "restart") &&
    !explicitPort &&
    env.PORT !== undefined &&
    String(env.PORT).trim() !== ""
  ) {
    port = parsePortValue(env.PORT, "PORT");
  }

  if (withDaemon && noDaemon) {
    throw new Error("Cannot combine --daemon and --no-daemon.");
  }

  if (withDaemon && port === daemonPort) {
    throw new Error(
      `Web --port (${port}) and --daemon-port (${daemonPort}) must not be equal when daemon is enabled.`,
    );
  }

  return {
    command,
    port,
    daemonPort,
    withDaemon,
    noDaemon,
    daemonRoot,
    foreground,
    only,
    lines,
    follow,
    explicitPort,
    explicitDaemonPort,
    explicitDaemonRoot,
  };
}

export function parseSupervisorArgs(argv) {
  const separatorIndex = argv.indexOf("--");
  if (separatorIndex === -1) {
    throw new Error('Supervisor invocation missing "--" command separator.');
  }

  const optionArgs = argv.slice(0, separatorIndex);
  const commandArgs = argv.slice(separatorIndex + 1);
  if (commandArgs.length === 0 || !commandArgs[0]) {
    throw new Error("Supervisor invocation missing target command.");
  }

  let service = "";
  let marker = "";
  let logPath = "";
  let cwd = "";

  for (const arg of optionArgs) {
    if (arg.startsWith("--service=")) {
      service = parseServiceTarget(
        arg.slice("--service=".length),
        "--service",
      );
    } else if (arg.startsWith("--marker=")) {
      marker = arg.slice("--marker=".length).trim();
    } else if (arg.startsWith("--log=")) {
      logPath = arg.slice("--log=".length).trim();
    } else if (arg.startsWith("--cwd=")) {
      cwd = arg.slice("--cwd=".length).trim();
    } else {
      throw new Error(`Unknown supervisor flag: "${arg}".`);
    }
  }

  if (!service || !/^[0-9a-f]{16,}$/i.test(marker) || !logPath || !cwd) {
    throw new Error(
      "Supervisor invocation requires valid --service, --marker, --log, and --cwd options.",
    );
  }

  return {
    service,
    marker,
    logPath: path.resolve(logPath),
    cwd: path.resolve(cwd),
    cmd: commandArgs[0],
    args: commandArgs.slice(1),
  };
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function ensureStateDir(stateDir) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  await chmod(stateDir, 0o700);
}

function getServiceJsonPath(stateDir, service) {
  return path.join(stateDir, `${service}.json`);
}

function getServiceLogPath(stateDir, service) {
  return path.join(stateDir, `${service}.log`);
}

async function writeServiceState(stateDir, service, record) {
  await ensureStateDir(stateDir);
  const jsonPath = getServiceJsonPath(stateDir, service);
  const tempPath = `${jsonPath}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  const payload = `${JSON.stringify(record, null, 2)}\n`;
  await writeFile(tempPath, payload, { encoding: "utf8", mode: 0o600 });
  await chmod(tempPath, 0o600);
  await rename(tempPath, jsonPath);
  await chmod(jsonPath, 0o600);
}

async function ensureSecureLogFile(logPath) {
  const handle = await open(logPath, "a", 0o600);
  await handle.close();
  await chmod(logPath, 0o600);
}

async function readServiceStateFile(stateDir, service) {
  const jsonPath = getServiceJsonPath(stateDir, service);
  try {
    const raw = await readFile(jsonPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { exists: true, valid: false, record: null, jsonPath };
    }
    return { exists: true, valid: true, record: parsed, jsonPath };
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return { exists: false, valid: false, record: null, jsonPath };
    }
    return { exists: true, valid: false, record: null, jsonPath };
  }
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && error.code === "EPERM") {
      return true;
    }
    return false;
  }
}

function isPidOrGroupAlive(pid) {
  let groupAlive = false;
  try {
    process.kill(-pid, 0);
    groupAlive = true;
  } catch (error) {
    if (error && typeof error === "object" && error.code === "EPERM") {
      groupAlive = true;
    }
  }
  return groupAlive || isProcessAlive(pid);
}

async function withControllerLock(stateDir, fn, { timeoutMs = 5000 } = {}) {
  await ensureStateDir(stateDir);
  const lockPath = path.join(stateDir, ".ctl.lock");
  const deadline = Date.now() + timeoutMs;
  let acquired = false;

  while (Date.now() < deadline) {
    try {
      const handle = await open(lockPath, "wx", 0o600);
      try {
        await handle.writeFile(
          `${JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() })}\n`,
          "utf8",
        );
      } finally {
        await handle.close();
      }
      await chmod(lockPath, 0o600).catch(() => {});
      acquired = true;
      break;
    } catch (error) {
      if (!(error && typeof error === "object" && error.code === "EEXIST")) {
        throw error;
      }

      try {
        const [raw, lockStat] = await Promise.all([
          readFile(lockPath, "utf8"),
          stat(lockPath),
        ]);
        let holderPid = null;
        try {
          const parsed = JSON.parse(raw);
          if (parsed && Number.isInteger(parsed.pid)) {
            holderPid = parsed.pid;
          }
        } catch {
          // Lock file may still be mid-write if brand new.
        }

        if (holderPid !== null) {
          if (!isProcessAlive(holderPid)) {
            await rm(lockPath, { force: true });
            continue;
          }
        } else if (Date.now() - lockStat.mtimeMs >= 500) {
          await rm(lockPath, { force: true });
          continue;
        }
      } catch (readErr) {
        if (
          readErr &&
          typeof readErr === "object" &&
          readErr.code === "ENOENT"
        ) {
          continue;
        }
      }

      await sleep(50);
    }
  }

  if (!acquired) {
    throw new Error(
      `Timed out waiting for dev-ctl lock (${lockPath}). Another dev-ctl command may still be running.`,
    );
  }

  try {
    return await fn();
  } finally {
    try {
      const raw = await readFile(lockPath, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && parsed.pid === process.pid) {
        await rm(lockPath, { force: true });
      }
    } catch {
      // Lock file was already cleaned up.
    }
  }
}

async function inspectNextDevLock(repoRoot) {
  const lockPath = path.join(repoRoot, ".next", "dev", "lock");
  try {
    const raw = await readFile(lockPath, "utf8");
    try {
      const info = JSON.parse(raw);
      if (
        info &&
        typeof info === "object" &&
        Number.isInteger(info.pid) &&
        isProcessAlive(info.pid)
      ) {
        return {
          exists: true,
          lockPath,
          activePid: info.pid,
          activePort: Number.isInteger(info.port) ? info.port : null,
        };
      }
    } catch {
      // Non-JSON or empty lockfile without an active JSON PID record.
    }
    return { exists: true, lockPath, activePid: null, activePort: null };
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ENOENT") {
      return { exists: false, lockPath, activePid: null, activePort: null };
    }
    return { exists: true, lockPath, activePid: null, activePort: null };
  }
}

async function cleanupMarkerChallengeFiles(stateDir, marker) {
  if (!stateDir || !marker) return;
  const pingPrefix = `.ping-${marker}`;
  const pongPrefix = `.pong-${marker}`;
  try {
    const entries = await readdir(stateDir);
    await Promise.all(
      entries
        .filter(
          (name) => name.startsWith(pingPrefix) || name.startsWith(pongPrefix),
        )
        .map((name) =>
          rm(path.join(stateDir, name), { force: true }).catch(() => {}),
        ),
    );
  } catch {
    // Ignore missing stateDir during cleanup.
  }
}

async function verifyOwnershipViaStateChallenge(pid, marker, stateDir) {
  if (!stateDir) return false;
  const nonce = randomBytes(8).toString("hex");
  const pingPath = path.join(stateDir, `.ping-${marker}-${nonce}`);
  const pingTmpPath = `${pingPath}.tmp.${process.pid}`;
  const pongPath = path.join(stateDir, `.pong-${marker}-${nonce}`);
  const expected = `${pid}:${marker}:${nonce}`;

  try {
    await rm(pongPath, { force: true });
    await writeFile(pingTmpPath, `${nonce}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    await chmod(pingTmpPath, 0o600);
    await rename(pingTmpPath, pingPath);

    const deadline = Date.now() + 450;
    while (Date.now() < deadline) {
      if (!isProcessAlive(pid)) return false;
      try {
        const reply = (await readFile(pongPath, "utf8")).trim();
        if (reply === expected) {
          return isProcessAlive(pid);
        }
      } catch {
        // Wait for live supervisor response.
      }
      await sleep(25);
    }
    return false;
  } catch {
    return false;
  } finally {
    await rm(pingTmpPath, { force: true }).catch(() => {});
    await rm(pingPath, { force: true }).catch(() => {});
    await rm(pongPath, { force: true }).catch(() => {});
  }
}

export async function verifyProcessOwnership(pid, marker, stateDir = null) {
  if (
    !Number.isInteger(pid) ||
    pid <= 0 ||
    typeof marker !== "string" ||
    !/^[0-9a-f]{16,}$/i.test(marker)
  ) {
    return false;
  }

  if (!isProcessAlive(pid)) {
    return false;
  }

  const expectedToken = `--marker=${marker}`;

  try {
    const { stdout } = await execFileAsync(
      "ps",
      ["-p", String(pid), "-o", "args="],
      {
        env: { ...process.env, COLUMNS: "4096" },
        timeout: 2000,
      },
    );
    return stdout.includes(expectedToken);
  } catch (error) {
    const code = error && typeof error === "object" ? error.code : undefined;
    const timedOutOrSignaled = Boolean(
      error &&
        typeof error === "object" &&
        (error.killed === true || Boolean(error.signal)),
    );
    if (
      !timedOutOrSignaled &&
      code !== "EPERM" &&
      code !== "ENOENT" &&
      code !== "EACCES"
    ) {
      // `ps` executed normally and reported that the PID does not exist.
      return false;
    }
  }

  // Fallback for minimal Linux containers without `ps`, `ps` timeouts, or
  // restricted sandboxes where setuid `/bin/ps` cannot be executed.
  try {
    const cmdline = await readFile(`/proc/${pid}/cmdline`, "utf8");
    return cmdline.split("\0").join(" ").includes(expectedToken);
  } catch {
    // `/proc` is unavailable on macOS; verify via live supervisor nonce challenge.
  }

  return verifyOwnershipViaStateChallenge(pid, marker, stateDir);
}

async function inspectServiceState(stateDir, service) {
  const logPath = getServiceLogPath(stateDir, service);
  const stateFile = await readServiceStateFile(stateDir, service);
  if (!stateFile.exists) {
    return {
      service,
      state: "stopped",
      staleCleaned: false,
      record: null,
      jsonPath: stateFile.jsonPath,
      logPath,
    };
  }

  const record = stateFile.record;
  const pid = record && typeof record.pid === "number" ? record.pid : -1;
  const marker =
    record && typeof record.marker === "string" ? record.marker : "";

  if (
    stateFile.valid &&
    isProcessAlive(pid) &&
    (await verifyProcessOwnership(pid, marker, stateDir))
  ) {
    return {
      service,
      state: "running",
      staleCleaned: false,
      record,
      jsonPath: stateFile.jsonPath,
      logPath:
        typeof record.logPath === "string" && record.logPath
          ? record.logPath
          : logPath,
    };
  }

  await rm(stateFile.jsonPath, { force: true });
  await cleanupMarkerChallengeFiles(stateDir, marker);
  return {
    service,
    state: "stopped",
    staleCleaned: true,
    record: null,
    jsonPath: stateFile.jsonPath,
    logPath,
  };
}

function probeTcpConnectOnce(port, host, timeoutMs = 250) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish({ connected: true, code: null }));
    socket.once("timeout", () => finish({ connected: false, code: "ETIMEDOUT" }));
    socket.once("error", (error) => {
      const code =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "ERR";
      finish({ connected: false, code });
    });
  });
}

function probeHostBindFree(port, host, { optionalFamily = false } = {}) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", (error) => {
      const code =
        error && typeof error === "object" && "code" in error
          ? String(error.code)
          : "ERR";
      if (
        optionalFamily &&
        (code === "EAFNOSUPPORT" ||
          code === "EADDRNOTAVAIL" ||
          code === "EINVAL")
      ) {
        resolve({ free: true, code: null });
        return;
      }
      resolve({ free: false, code });
    });

    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve({ free: true, code: null }));
    });
  });
}

export async function isPortAvailable(port) {
  const ipv4Connect = await probeTcpConnectOnce(port, "127.0.0.1");
  if (ipv4Connect.connected) {
    return false;
  }
  const ipv4Bind = await probeHostBindFree(port, "127.0.0.1", {
    optionalFamily: false,
  });
  if (!ipv4Bind.free) {
    return false;
  }

  const ipv6Connect = await probeTcpConnectOnce(port, "::1");
  if (ipv6Connect.connected) {
    return false;
  }
  const ipv6Bind = await probeHostBindFree(port, "::1", {
    optionalFamily: true,
  });
  return ipv6Bind.free;
}

export async function waitForTcpReady(
  port,
  {
    timeoutMs = 20000,
    intervalMs = 150,
    isAlive = () => true,
  } = {},
) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (!(await isAlive())) {
      return { status: "exited" };
    }

    const ipv4 = await probeTcpConnectOnce(port, "127.0.0.1", 200);
    if (ipv4.connected) {
      return (await isAlive()) ? { status: "ready" } : { status: "exited" };
    }

    const ipv6 = await probeTcpConnectOnce(port, "::1", 200);
    if (ipv6.connected) {
      return (await isAlive()) ? { status: "ready" } : { status: "exited" };
    }

    await sleep(intervalMs);
  }

  if (!(await isAlive())) {
    return { status: "exited" };
  }
  return { status: "warming_up" };
}

async function readRedactedLogTail(logPath, maxLines = 30) {
  try {
    const content = await readFile(logPath, "utf8");
    const redacted = redactSensitiveLogText(content);
    const split = redacted.split(/\r?\n/);
    if (split.length > 0 && split[split.length - 1] === "") {
      split.pop();
    }
    return split.slice(-maxLines).join("\n");
  } catch {
    return "";
  }
}

async function runEnvCheck({ repoRoot, env, stdout, stderr }) {
  const checkScript = path.join(repoRoot, "scripts", "check-env.mjs");

  return new Promise((resolve) => {
    const child = spawn(process.execPath, [checkScript, "--mode=development"], {
      cwd: repoRoot,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const outTransform = createRedactingLineTransform((chunk) =>
      stdout.write(chunk),
    );
    const errTransform = createRedactingLineTransform((chunk) =>
      stderr.write(chunk),
    );

    child.stdout.on("data", (chunk) => outTransform.push(chunk));
    child.stderr.on("data", (chunk) => errTransform.push(chunk));

    child.once("error", (error) => {
      outTransform.flush();
      errTransform.flush();
      stderr.write(
        `Failed to run environment check: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      resolve(1);
    });

    child.once("close", (code) => {
      outTransform.flush();
      errTransform.flush();
      resolve(typeof code === "number" ? code : 1);
    });
  });
}

async function terminateProcessGroup(pid, stopTimeoutMs) {
  try {
    process.kill(-pid, "SIGTERM");
  } catch (error) {
    if (error && typeof error === "object" && error.code === "ESRCH") {
      try {
        process.kill(pid, "SIGTERM");
      } catch (innerError) {
        if (
          !(
            innerError &&
            typeof innerError === "object" &&
            innerError.code === "ESRCH"
          )
        ) {
          throw innerError;
        }
      }
    } else {
      throw error;
    }
  }

  const termDeadline = Date.now() + stopTimeoutMs;
  while (Date.now() < termDeadline) {
    if (!isPidOrGroupAlive(pid)) {
      return true;
    }
    await sleep(100);
  }

  if (!isPidOrGroupAlive(pid)) {
    return true;
  }

  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Ignore ESRCH on group if leader already exited.
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Ignore ESRCH if leader already exited.
  }

  const killDeadline = Date.now() + 1000;
  while (Date.now() < killDeadline) {
    if (!isPidOrGroupAlive(pid)) {
      return true;
    }
    await sleep(50);
  }

  return !isPidOrGroupAlive(pid);
}

async function stopSingleService({
  service,
  stateDir,
  repoRoot,
  stopTimeoutMs,
  stdout,
  stderr,
  silent = false,
}) {
  const jsonPath = getServiceJsonPath(stateDir, service);
  const stateFile = await readServiceStateFile(stateDir, service);

  if (!stateFile.exists) {
    if (!silent) {
      stdout.write(`${service}: already stopped\n`);
    }
    return { ok: true, stopped: false, alreadyStopped: true };
  }

  const record = stateFile.record;
  const pid = record && typeof record.pid === "number" ? record.pid : -1;
  const marker =
    record && typeof record.marker === "string" ? record.marker : "";
  const usesDefaultNext = Boolean(record && record.usesDefaultNext === true);

  const ownedAndAlive =
    stateFile.valid &&
    isProcessAlive(pid) &&
    (await verifyProcessOwnership(pid, marker, stateDir));

  if (!ownedAndAlive) {
    await rm(jsonPath, { force: true });
    await cleanupMarkerChallengeFiles(stateDir, marker);
    if (!silent) {
      stdout.write(`${service}: already stopped (cleaned stale state)\n`);
    }
    return { ok: true, stopped: false, alreadyStopped: true };
  }

  const terminated = await terminateProcessGroup(pid, stopTimeoutMs);
  if (!terminated) {
    stderr.write(
      `Error: ${service} (PID ${pid}) survived SIGKILL; keeping ${jsonPath} intact so process group -${pid} can be inspected or terminated manually.\n`,
    );
    return { ok: false, stopped: false, alreadyStopped: false };
  }

  await rm(jsonPath, { force: true });
  await cleanupMarkerChallengeFiles(stateDir, marker);

  if (service === "web" && usesDefaultNext) {
    const lockInfo = await inspectNextDevLock(repoRoot);
    if (lockInfo.exists && lockInfo.activePid === null) {
      await rm(lockInfo.lockPath, { force: true });
    }
  }

  if (!silent) {
    stdout.write(`${service}: stopped (PID ${pid})\n`);
  }
  return { ok: true, stopped: true, alreadyStopped: false };
}

function buildServiceCommand({
  service,
  repoRoot,
  env,
  port,
  daemonPort,
  daemonRoot,
}) {
  if (service === "web") {
    const customWebScript = env.VIDELITY_DEV_WEB_SCRIPT?.trim();
    if (customWebScript) {
      return {
        cmd: process.execPath,
        args: [path.resolve(customWebScript), "--port", String(port)],
        url: `http://localhost:${port}`,
        targetPort: port,
        usesDefaultNext: false,
      };
    }
    return {
      cmd: process.execPath,
      args: [
        path.join(repoRoot, "node_modules", "next", "dist", "bin", "next"),
        "dev",
        "--port",
        String(port),
      ],
      url: `http://localhost:${port}`,
      targetPort: port,
      usesDefaultNext: true,
    };
  }

  const daemonArgs = [
    path.join(repoRoot, "daemon", "cli.mjs"),
    `--port=${daemonPort}`,
    `--app-url=http://localhost:${port}`,
    `--app-url=http://127.0.0.1:${port}`,
  ];
  if (daemonRoot) {
    daemonArgs.push(`--root=${daemonRoot}`);
  }
  return {
    cmd: process.execPath,
    args: daemonArgs,
    url: `http://127.0.0.1:${daemonPort}`,
    targetPort: daemonPort,
    usesDefaultNext: false,
  };
}

async function spawnManagedService({
  service,
  stateDir,
  repoRoot,
  env,
  port,
  daemonPort,
  daemonRoot,
  readyTimeoutMs,
  stdout,
  stderr,
}) {
  const spec = buildServiceCommand({
    service,
    repoRoot,
    env,
    port,
    daemonPort,
    daemonRoot,
  });

  if (spec.usesDefaultNext) {
    const lockInfo = await inspectNextDevLock(repoRoot);
    if (lockInfo.activePid !== null) {
      const portSuffix =
        lockInfo.activePort !== null ? ` on port ${lockInfo.activePort}` : "";
      stderr.write(
        `Error: Cannot start web because an active Next.js dev server (PID ${lockInfo.activePid}${portSuffix}) holds .next/dev/lock. Stop that process first.\n`,
      );
      return { ok: false, startedHere: false, record: null };
    }
  }

  const portFree = await isPortAvailable(spec.targetPort);
  if (!portFree) {
    stderr.write(
      `Error: Cannot start ${service} because TCP port ${spec.targetPort} is already in use by another process. Stop the conflicting process or choose a different port.\n`,
    );
    return { ok: false, startedHere: false, record: null };
  }

  await ensureStateDir(stateDir);
  const logPath = getServiceLogPath(stateDir, service);
  await ensureSecureLogFile(logPath);
  const logBeforeStat = await stat(logPath).catch(() => ({ size: 0 }));

  const marker = randomBytes(16).toString("hex");
  const supervisorArgs = [
    SCRIPT_PATH,
    "__supervisor",
    `--service=${service}`,
    `--marker=${marker}`,
    `--log=${logPath}`,
    `--cwd=${repoRoot}`,
    "--",
    spec.cmd,
    ...spec.args,
  ];

  const childEnv = { ...env };
  if (service === "web") {
    childEnv.PORT = String(port);
  }

  const child = spawn(process.execPath, supervisorArgs, {
    cwd: repoRoot,
    detached: true,
    stdio: "ignore",
    env: childEnv,
  });

  if (!child.pid) {
    stderr.write(`Error: Failed to spawn ${service} supervisor process.\n`);
    return { ok: false, startedHere: false, record: null };
  }

  child.unref();

  const record = {
    service,
    pid: child.pid,
    marker,
    port: spec.targetPort,
    url: spec.url,
    logPath,
    startedAt: new Date().toISOString(),
    usesDefaultNext: spec.usesDefaultNext,
    daemonRoot: service === "daemon" ? daemonRoot : null,
  };

  await writeServiceState(stateDir, service, record);

  const readiness = await waitForTcpReady(spec.targetPort, {
    timeoutMs: readyTimeoutMs,
    intervalMs: 150,
    isAlive: async () => isProcessAlive(record.pid),
  });

  if (readiness.status === "exited") {
    await sleep(50);
    const tail = await readRedactedLogTail(logPath, 30);
    const onDisk = await readServiceStateFile(stateDir, service);
    if (onDisk.valid && onDisk.record && onDisk.record.marker === record.marker) {
      await rm(getServiceJsonPath(stateDir, service), { force: true });
    }
    await cleanupMarkerChallengeFiles(stateDir, record.marker);
    stderr.write(
      `Error: ${service} exited prematurely before becoming ready on port ${spec.targetPort}.\n`,
    );
    if (tail) {
      stderr.write(`--- ${service}.log (last lines) ---\n${tail}\n`);
    }
    return { ok: false, startedHere: false, record: null };
  }

  if (readiness.status === "warming_up") {
    stdout.write(
      `Started ${service} (PID ${record.pid}, warming up): ${record.url} | log: ${logPath}\n`,
    );
  } else {
    stdout.write(
      `Started ${service} (PID ${record.pid}): ${record.url} | log: ${logPath}\n`,
    );
  }

  return {
    ok: true,
    startedHere: true,
    record,
    initialLogOffset: logBeforeStat.size,
  };
}

async function runForegroundFollow({
  webRecord,
  initialLogOffset,
  withDaemon,
  stateDir,
  repoRoot,
  stopTimeoutMs,
  stdout,
  stderr,
}) {
  let offset = initialLogOffset;
  let shuttingDown = false;
  let decoder = new StringDecoder("utf8");
  const lineTransform = createRedactingLineTransform((chunk) =>
    stdout.write(chunk),
  );

  const flushStreamBuffers = () => {
    const trailing = decoder.end();
    if (trailing) {
      lineTransform.push(trailing);
    }
    lineTransform.flush();
    decoder = new StringDecoder("utf8");
  };

  const flushNewLogBytes = async () => {
    try {
      const fileStat = await stat(webRecord.logPath);
      if (fileStat.size < offset) {
        offset = 0;
        flushStreamBuffers();
      }
      if (fileStat.size > offset) {
        const handle = await open(webRecord.logPath, "r");
        try {
          const length = fileStat.size - offset;
          const buffer = Buffer.alloc(length);
          const { bytesRead } = await handle.read(buffer, 0, length, offset);
          if (bytesRead > 0) {
            offset += bytesRead;
            const decoded = decoder.write(buffer.subarray(0, bytesRead));
            if (decoded) {
              lineTransform.push(decoded);
            }
          }
        } finally {
          await handle.close();
        }
      }
    } catch {
      // Log file may not have new data yet.
    }
  };

  return new Promise((resolve) => {
    let finished = false;
    const finish = (code) => {
      if (finished) return;
      finished = true;
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      resolve(code);
    };

    const shutdownAll = async () => {
      if (shuttingDown) return;
      shuttingDown = true;
      const targets = withDaemon ? ["daemon", "web"] : ["web"];
      let allClean = true;
      for (const target of targets) {
        const res = await stopSingleService({
          service: target,
          stateDir,
          repoRoot,
          stopTimeoutMs,
          stdout,
          stderr,
        });
        if (!res.ok) {
          allClean = false;
        }
      }
      await flushNewLogBytes();
      flushStreamBuffers();
      finish(allClean ? 0 : 1);
    };

    const onSignal = () => {
      void shutdownAll();
    };

    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    const loop = async () => {
      while (!finished && !shuttingDown) {
        await flushNewLogBytes();
        const alive =
          isProcessAlive(webRecord.pid) &&
          (await verifyProcessOwnership(
            webRecord.pid,
            webRecord.marker,
            stateDir,
          ));
        if (!alive) {
          await flushNewLogBytes();
          flushStreamBuffers();
          const onDisk = await readServiceStateFile(stateDir, "web");
          if (
            onDisk.valid &&
            onDisk.record &&
            onDisk.record.marker === webRecord.marker
          ) {
            await rm(getServiceJsonPath(stateDir, "web"), { force: true });
          }
          let exitCode = 0;
          if (withDaemon) {
            const res = await stopSingleService({
              service: "daemon",
              stateDir,
              repoRoot,
              stopTimeoutMs,
              stdout,
              stderr,
            });
            if (!res.ok) {
              exitCode = 1;
            }
          }
          finish(exitCode);
          return;
        }
        await sleep(200);
      }
    };

    void loop();
  });
}

async function handleStart({
  options,
  stateDir,
  repoRoot,
  env,
  stdout,
  stderr,
}) {
  const envExitCode = await runEnvCheck({ repoRoot, env, stdout, stderr });
  if (envExitCode !== 0) {
    return envExitCode;
  }

  await ensureStateDir(stateDir);

  const readyTimeoutMs =
    Number(env.VIDELITY_DEV_READY_TIMEOUT_MS) > 0
      ? Number(env.VIDELITY_DEV_READY_TIMEOUT_MS)
      : 20000;
  const stopTimeoutMs =
    Number(env.VIDELITY_DEV_STOP_TIMEOUT_MS) > 0
      ? Number(env.VIDELITY_DEV_STOP_TIMEOUT_MS)
      : 6000;

  const webInspection = await inspectServiceState(stateDir, "web");
  const daemonInspection = options.withDaemon
    ? await inspectServiceState(stateDir, "daemon")
    : null;

  if (webInspection.state === "running" && webInspection.record) {
    if (options.explicitPort && webInspection.record.port !== options.port) {
      stderr.write(
        `Error: web is already running on port ${webInspection.record.port} (PID ${webInspection.record.pid}), which conflicts with explicit --port=${options.port}. Run "./dev.sh restart --port=${options.port}" to apply the new port.\n`,
      );
      return 1;
    }
    if (
      options.withDaemon &&
      (!daemonInspection || daemonInspection.state !== "running") &&
      webInspection.record.port === options.daemonPort
    ) {
      stderr.write(
        `Error: Running web port (${webInspection.record.port}) conflicts with --daemon-port (${options.daemonPort}). Choose a different --daemon-port or restart web on another port.\n`,
      );
      return 1;
    }
  }

  if (
    daemonInspection &&
    daemonInspection.state === "running" &&
    daemonInspection.record
  ) {
    if (
      options.explicitDaemonPort &&
      daemonInspection.record.port !== options.daemonPort
    ) {
      stderr.write(
        `Error: daemon is already running on port ${daemonInspection.record.port} (PID ${daemonInspection.record.pid}), which conflicts with explicit --daemon-port=${options.daemonPort}. Run "./dev.sh restart --daemon --daemon-port=${options.daemonPort}" to apply the new port.\n`,
      );
      return 1;
    }
    if (
      options.explicitDaemonRoot &&
      (daemonInspection.record.daemonRoot ?? null) !== options.daemonRoot
    ) {
      stderr.write(
        `Error: daemon is already running with workspace root "${daemonInspection.record.daemonRoot ?? "(default)"}" (PID ${daemonInspection.record.pid}), which conflicts with explicit --daemon-root="${options.daemonRoot}". Run "./dev.sh restart --daemon --daemon-root=${options.daemonRoot}" to apply the new workspace root.\n`,
      );
      return 1;
    }
  }

  let webRecord = webInspection.record;
  let startedWebHere = false;
  let webInitialLogOffset = 0;

  if (webInspection.state === "running" && webRecord) {
    stdout.write(
      `web is already running (PID ${webRecord.pid}): ${webRecord.url} | log: ${webInspection.logPath}\n`,
    );
    const currentStat = await stat(webInspection.logPath).catch(() => ({
      size: 0,
    }));
    webInitialLogOffset = currentStat.size;
  } else {
    const webResult = await spawnManagedService({
      service: "web",
      stateDir,
      repoRoot,
      env,
      port: options.port,
      daemonPort: options.daemonPort,
      daemonRoot: options.daemonRoot,
      readyTimeoutMs,
      stdout,
      stderr,
    });
    if (!webResult.ok || !webResult.record) {
      return 1;
    }
    webRecord = webResult.record;
    startedWebHere = webResult.startedHere;
    webInitialLogOffset = webResult.initialLogOffset ?? 0;
  }

  if (options.withDaemon) {
    if (
      daemonInspection &&
      daemonInspection.state === "running" &&
      daemonInspection.record
    ) {
      stdout.write(
        `daemon is already running (PID ${daemonInspection.record.pid}): ${daemonInspection.record.url} | log: ${daemonInspection.logPath}\n`,
      );
    } else {
      const daemonResult = await spawnManagedService({
        service: "daemon",
        stateDir,
        repoRoot,
        env,
        port: webRecord.port || options.port,
        daemonPort: options.daemonPort,
        daemonRoot: options.daemonRoot,
        readyTimeoutMs,
        stdout,
        stderr,
      });
      if (!daemonResult.ok) {
        if (startedWebHere) {
          await stopSingleService({
            service: "web",
            stateDir,
            repoRoot,
            stopTimeoutMs,
            stdout,
            stderr,
          });
        }
        return 1;
      }
    }
  }

  if (options.foreground && webRecord) {
    return runForegroundFollow({
      webRecord,
      initialLogOffset: webInitialLogOffset,
      withDaemon: options.withDaemon,
      stateDir,
      repoRoot,
      stopTimeoutMs,
      stdout,
      stderr,
    });
  }

  return 0;
}

async function handleStop({
  options,
  stateDir,
  repoRoot,
  env,
  stdout,
  stderr,
}) {
  const stopTimeoutMs =
    Number(env.VIDELITY_DEV_STOP_TIMEOUT_MS) > 0
      ? Number(env.VIDELITY_DEV_STOP_TIMEOUT_MS)
      : 6000;

  const targets = options.only ? [options.only] : ["daemon", "web"];
  let allClean = true;
  for (const service of targets) {
    const result = await stopSingleService({
      service,
      stateDir,
      repoRoot,
      stopTimeoutMs,
      stdout,
      stderr,
    });
    if (!result.ok) {
      allClean = false;
    }
  }
  return allClean ? 0 : 1;
}

async function handleRestart({
  options,
  stateDir,
  repoRoot,
  env,
  stdout,
  stderr,
}) {
  const daemonBefore = await inspectServiceState(stateDir, "daemon");
  const webBefore = await inspectServiceState(stateDir, "web");

  let effectiveWithDaemon = options.withDaemon;
  let effectiveDaemonPort = options.daemonPort;
  let effectiveDaemonRoot = options.daemonRoot;
  let effectivePort = options.port;

  if (
    !options.explicitPort &&
    webBefore.state === "running" &&
    webBefore.record &&
    Number.isInteger(webBefore.record.port)
  ) {
    effectivePort = webBefore.record.port;
  }

  if (options.noDaemon) {
    effectiveWithDaemon = false;
  } else if (daemonBefore.state === "running") {
    effectiveWithDaemon = true;
    if (
      !options.explicitDaemonPort &&
      daemonBefore.record &&
      Number.isInteger(daemonBefore.record.port)
    ) {
      effectiveDaemonPort = daemonBefore.record.port;
    }
    if (
      !options.explicitDaemonRoot &&
      daemonBefore.record &&
      typeof daemonBefore.record.daemonRoot === "string"
    ) {
      effectiveDaemonRoot = daemonBefore.record.daemonRoot;
    }
  }

  if (effectiveWithDaemon && effectivePort === effectiveDaemonPort) {
    stderr.write(
      `Error: Web --port (${effectivePort}) and --daemon-port (${effectiveDaemonPort}) must not be equal when daemon is enabled.\n`,
    );
    return 1;
  }

  const stopExitCode = await handleStop({
    options: { only: null },
    stateDir,
    repoRoot,
    env,
    stdout,
    stderr,
  });
  if (stopExitCode !== 0) {
    return 1;
  }

  return handleStart({
    options: {
      ...options,
      command: "start",
      port: effectivePort,
      withDaemon: effectiveWithDaemon,
      daemonPort: effectiveDaemonPort,
      daemonRoot: effectiveDaemonRoot,
    },
    stateDir,
    repoRoot,
    env,
    stdout,
    stderr,
  });
}

async function handleStatus({ stateDir, stdout }) {
  let webRunning = false;

  for (const service of SERVICES) {
    const inspection = await inspectServiceState(stateDir, service);
    if (inspection.state === "running" && inspection.record) {
      if (service === "web") webRunning = true;
      stdout.write(
        `${service}: running | PID ${inspection.record.pid} | ${inspection.record.url} | log: ${inspection.logPath}\n`,
      );
    } else if (inspection.staleCleaned) {
      stdout.write(
        `${service}: stopped (cleaned stale state) | log: ${inspection.logPath}\n`,
      );
    } else {
      stdout.write(`${service}: stopped | log: ${inspection.logPath}\n`);
    }
  }

  return webRunning ? 0 : 1;
}

async function handleLogs({ options, stateDir, stdout }) {
  const targets = options.only ? [options.only] : SERVICES;
  const multiService = targets.length > 1;
  const offsets = new Map();
  let printedAny = false;

  for (const service of targets) {
    const logPath = getServiceLogPath(stateDir, service);
    try {
      const fileStat = await stat(logPath);
      const tail = await readRedactedLogTail(logPath, options.lines);
      offsets.set(service, fileStat.size);
      if (tail.length > 0) {
        if (multiService) {
          stdout.write(`==> ${service} (${logPath}) <==\n`);
        }
        stdout.write(`${tail}\n`);
        printedAny = true;
      }
    } catch {
      offsets.set(service, 0);
    }
  }

  if (!printedAny && !options.follow) {
    stdout.write(`No log output found in ${stateDir}.\n`);
    return 0;
  }

  if (!options.follow) {
    return 0;
  }

  const decoders = new Map();
  const transforms = new Map();

  for (const service of targets) {
    decoders.set(service, new StringDecoder("utf8"));
    let atLineStart = true;
    transforms.set(
      service,
      createRedactingLineTransform((redactedChunk) => {
        if (!multiService) {
          stdout.write(redactedChunk);
          return;
        }
        let formatted = "";
        let index = 0;
        while (index < redactedChunk.length) {
          if (atLineStart) {
            formatted += `[${service}] `;
            atLineStart = false;
          }
          const newlineIndex = redactedChunk.indexOf("\n", index);
          if (newlineIndex === -1) {
            formatted += redactedChunk.slice(index);
            break;
          }
          formatted += redactedChunk.slice(index, newlineIndex + 1);
          atLineStart = true;
          index = newlineIndex + 1;
        }
        stdout.write(formatted);
      }),
    );
  }

  const flushServiceStream = (service) => {
    const decoder = decoders.get(service);
    const transform = transforms.get(service);
    if (decoder && transform) {
      const trailing = decoder.end();
      if (trailing) {
        transform.push(trailing);
      }
      transform.flush();
      decoders.set(service, new StringDecoder("utf8"));
    }
  };

  return new Promise((resolve) => {
    let stopped = false;
    const stopFollowing = () => {
      if (stopped) return;
      stopped = true;
      process.off("SIGINT", stopFollowing);
      process.off("SIGTERM", stopFollowing);
      for (const service of targets) {
        flushServiceStream(service);
      }
      resolve(0);
    };

    process.once("SIGINT", stopFollowing);
    process.once("SIGTERM", stopFollowing);

    const pollLogs = async () => {
      while (!stopped) {
        for (const service of targets) {
          const logPath = getServiceLogPath(stateDir, service);
          try {
            const fileStat = await stat(logPath);
            let currentOffset = offsets.get(service) ?? 0;
            if (fileStat.size < currentOffset) {
              currentOffset = 0;
              flushServiceStream(service);
            }
            if (fileStat.size > currentOffset) {
              const handle = await open(logPath, "r");
              try {
                const length = fileStat.size - currentOffset;
                const buffer = Buffer.alloc(length);
                const { bytesRead } = await handle.read(
                  buffer,
                  0,
                  length,
                  currentOffset,
                );
                if (bytesRead > 0) {
                  offsets.set(service, currentOffset + bytesRead);
                  const decoder = decoders.get(service);
                  const transform = transforms.get(service);
                  if (decoder && transform) {
                    const decoded = decoder.write(
                      buffer.subarray(0, bytesRead),
                    );
                    if (decoded) {
                      transform.push(decoded);
                    }
                  }
                }
              } finally {
                await handle.close();
              }
            }
          } catch {
            // File may not exist yet.
          }
        }
        await sleep(200);
      }
    };

    void pollLogs();
  });
}

async function listGroupPeerPids(pgid, selfPid) {
  try {
    const { stdout } = await execFileAsync("ps", ["-o", "pid=,pgid="], {
      timeout: 1500,
    });
    const peers = [];
    for (const line of stdout.split(/\r?\n/)) {
      const match = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
      if (match) {
        const pid = Number(match[1]);
        const group = Number(match[2]);
        if (group === pgid && pid !== selfPid) {
          peers.push(pid);
        }
      }
    }
    return peers;
  } catch {
    // Fallback to `/proc` on Linux when `ps` is unavailable.
  }

  try {
    const entries = await readdir("/proc");
    const peers = [];
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue;
      const pid = Number(entry);
      if (pid === selfPid) continue;
      try {
        const statText = await readFile(`/proc/${pid}/stat`, "utf8");
        const closeParen = statText.lastIndexOf(")");
        if (closeParen !== -1) {
          const fields = statText
            .slice(closeParen + 1)
            .trim()
            .split(/\s+/);
          const group = Number(fields[2]);
          if (group === pgid) {
            peers.push(pid);
          }
        }
      } catch {
        // Process exited concurrently.
      }
    }
    return peers;
  } catch {
    return null;
  }
}

function cleanupSupervisorChallengeFilesSync(stateDir, marker) {
  const pingPrefix = `.ping-${marker}`;
  const pongPrefix = `.pong-${marker}`;
  try {
    const entries = readdirSync(stateDir);
    for (const name of entries) {
      if (name.startsWith(pingPrefix) || name.startsWith(pongPrefix)) {
        rmSync(path.join(stateDir, name), { force: true });
      }
    }
  } catch {
    // Ignore missing stateDir during final teardown.
  }
}

function runSupervisor(supervisor) {
  const { service, marker, logPath, cwd, cmd, args } = supervisor;
  const stateDir = path.dirname(logPath);
  const pingPrefix = `.ping-${marker}-`;

  const fd = openSync(logPath, "a", 0o600);
  try {
    chmodSync(logPath, 0o600);
  } catch {
    // Best-effort permission enforcement.
  }

  let logClosed = false;
  const writeLogRaw = (text) => {
    if (logClosed || !text) return;
    try {
      writeSync(fd, text, null, "utf8");
    } catch {
      // Ignore write errors during final teardown.
    }
  };

  writeLogRaw(
    `\n[${new Date().toISOString()}] [dev-ctl] Starting ${service} supervisor (PID ${process.pid})\n`,
  );

  const pingInterval = setInterval(() => {
    try {
      const entries = readdirSync(stateDir);
      for (const entry of entries) {
        if (!entry.startsWith(pingPrefix) || entry.includes(".tmp.")) {
          continue;
        }
        const entryPath = path.join(stateDir, entry);
        const nonce = readFileSync(entryPath, "utf8").trim();
        if (!nonce || entry !== `.ping-${marker}-${nonce}`) {
          rmSync(entryPath, { force: true });
          continue;
        }
        const pongPath = path.join(stateDir, `.pong-${marker}-${nonce}`);
        const pongTmpPath = `${pongPath}.tmp.${process.pid}`;
        writeFileSync(pongTmpPath, `${process.pid}:${marker}:${nonce}\n`, {
          encoding: "utf8",
          mode: 0o600,
        });
        chmodSync(pongTmpPath, 0o600);
        renameSync(pongTmpPath, pongPath);
        rmSync(entryPath, { force: true });
      }
    } catch {
      // Ignore transient ping/pong races.
    }
  }, 40);
  pingInterval.unref();

  const child = spawn(cmd, args, {
    cwd,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });

  const stdoutTransform = createRedactingLineTransform(writeLogRaw);
  const stderrTransform = createRedactingLineTransform(writeLogRaw);

  child.stdout.on("data", (chunk) => stdoutTransform.push(chunk));
  child.stderr.on("data", (chunk) => stderrTransform.push(chunk));

  let shuttingDownGroup = false;
  let exiting = false;

  const forwardSignal = (signal) => {
    if (shuttingDownGroup) return;
    shuttingDownGroup = true;
    try {
      process.kill(-process.pid, signal);
    } catch {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          child.kill(signal);
        } catch {
          // Child already exited.
        }
      }
    }
  };

  process.on("SIGTERM", () => forwardSignal("SIGTERM"));
  process.on("SIGINT", () => forwardSignal("SIGINT"));

  const cleanupAndExit = async (exitCode, reason) => {
    if (exiting) return;
    exiting = true;
    shuttingDownGroup = true;

    clearInterval(pingInterval);
    stdoutTransform.flush();
    stderrTransform.flush();
    writeLogRaw(
      `[${new Date().toISOString()}] [dev-ctl] ${service} stopped (${reason})\n`,
    );
    if (!logClosed) {
      logClosed = true;
      try {
        closeSync(fd);
      } catch {
        // Ignore close error.
      }
    }
    cleanupSupervisorChallengeFilesSync(stateDir, marker);

    try {
      process.kill(-process.pid, "SIGTERM");
    } catch {
      // Process group may have no other members.
    }

    const termDeadline = Date.now() + 400;
    while (Date.now() < termDeadline) {
      const peers = await listGroupPeerPids(process.pid, process.pid);
      if (peers === null) {
        if (!child.pid || !isProcessAlive(child.pid)) {
          break;
        }
      } else if (!peers.some((peerPid) => isProcessAlive(peerPid))) {
        break;
      }
      await sleep(50);
    }

    const survivingPeers = await listGroupPeerPids(process.pid, process.pid);
    if (survivingPeers && survivingPeers.length > 0) {
      for (const peerPid of survivingPeers) {
        try {
          process.kill(peerPid, "SIGKILL");
        } catch {
          // Peer already exited.
        }
      }
      await sleep(50);
    } else if (child.pid && isProcessAlive(child.pid)) {
      try {
        process.kill(child.pid, "SIGKILL");
      } catch {
        // Child already exited.
      }
    }

    process.exit(exitCode);
  };

  child.once("error", (error) => {
    const message = redactSensitiveLogText(
      error instanceof Error ? error.message : String(error),
    );
    writeLogRaw(
      `[${new Date().toISOString()}] [dev-ctl] Failed to launch ${service}: ${message}\n`,
    );
    void cleanupAndExit(1, "spawn error");
  });

  child.once("close", (code, signal) => {
    const reason =
      typeof code === "number" ? `code ${code}` : `signal ${signal ?? "unknown"}`;
    void cleanupAndExit(typeof code === "number" ? code : 0, reason);
  });

  return new Promise(() => {
    // Supervisor exits explicitly when child and peers terminate.
  });
}

export async function runDevCtl(
  argv,
  {
    env = process.env,
    repoRoot = REPO_ROOT,
    stdout = process.stdout,
    stderr = process.stderr,
  } = {},
) {
  let parsed;
  try {
    parsed = parseDevCtlArgs(argv, env);
  } catch (error) {
    stderr.write(
      `Error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }

  if (parsed.command === "__supervisor") {
    await runSupervisor(parsed.supervisor);
    return 0;
  }

  if (parsed.command === "help") {
    stdout.write(`${formatUsageText()}\n`);
    return 0;
  }

  const stateDir = resolveStateDir(env, repoRoot);

  try {
    switch (parsed.command) {
      case "start":
        return await withControllerLock(stateDir, () =>
          handleStart({
            options: parsed,
            stateDir,
            repoRoot,
            env,
            stdout,
            stderr,
          }),
        );
      case "stop":
        return await withControllerLock(stateDir, () =>
          handleStop({
            options: parsed,
            stateDir,
            repoRoot,
            env,
            stdout,
            stderr,
          }),
        );
      case "restart":
        return await withControllerLock(stateDir, () =>
          handleRestart({
            options: parsed,
            stateDir,
            repoRoot,
            env,
            stdout,
            stderr,
          }),
        );
      case "status":
        return await handleStatus({ stateDir, stdout });
      case "logs":
        return await handleLogs({ options: parsed, stateDir, stdout });
      default:
        stderr.write(`Error: Unsupported command "${parsed.command}".\n`);
        return 1;
    }
  } catch (error) {
    stderr.write(
      `Error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 1;
  }
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  runDevCtl(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error) => {
      console.error(
        `Error: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exit(1);
    });
}
