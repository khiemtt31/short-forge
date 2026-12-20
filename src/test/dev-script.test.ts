import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  createRedactingLineTransform,
  DEFAULT_DAEMON_PORT,
  DEFAULT_WEB_PORT,
  isPortAvailable,
  isProcessAlive,
  parseDevCtlArgs,
  redactSensitiveLogText,
} from "../../scripts/dev-ctl.mjs";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DEV_SH_PATH = path.join(REPO_ROOT, "dev.sh");

const MOCK_WEB_SERVER_SOURCE = `#!/usr/bin/env node
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import http from "node:http";

const portFlagIndex = process.argv.indexOf("--port");
const port = Number(
  portFlagIndex !== -1 ? process.argv[portFlagIndex + 1] : process.env.PORT || 3000,
);

// Spawn a child worker in the same process group without manually forwarding
// SIGTERM to it, proving that "./dev.sh stop" and supervisor crash-cleanup
// terminate the entire process group including child workers.
const worker = spawn(
  process.execPath,
  ["-e", "setInterval(() => {}, 10000);"],
  { detached: false, stdio: "ignore" },
);

if (process.env.MOCK_WEB_PIDS_FILE) {
  writeFileSync(
    process.env.MOCK_WEB_PIDS_FILE,
    JSON.stringify({ webPid: process.pid, workerPid: worker.pid }),
    "utf8",
  );
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, pid: process.pid, port }));
});

server.listen(port, "127.0.0.1", () => {
  console.log(\`Mock web server listening on http://127.0.0.1:\${port}\`);
  console.log("Simulated leak: sb_secret_mock_log_leak_987654321");
  console.log("SUPABASE_SECRET_KEY=mock_supabase_secret_val");
  console.log("GEMINI_API_KEY=mock_gemini_secret_val");
});

const shutdown = () => {
  server.close(() => {
    process.exit(0);
  });
};
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
`;

interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

interface SandboxFixture {
  baseDir: string;
  stateDir: string;
  homeDir: string;
  workspaceDir: string;
  mockWebPath: string;
  pidsFilePath: string;
}

const tempDirs: string[] = [];
const activeStateDirs: Array<{ stateDir: string; homeDir: string }> = [];
const openServers: net.Server[] = [];
const trackedChildPids = new Set<number>();

function isSafeTrackedPid(pid: unknown): pid is number {
  return (
    typeof pid === "number" &&
    Number.isInteger(pid) &&
    pid > 1 &&
    pid !== process.pid &&
    pid !== process.ppid
  );
}

function trackChildPid(pid: unknown): void {
  if (isSafeTrackedPid(pid)) {
    trackedChildPids.add(pid);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitFor<T>(
  check: () => Promise<T | null | false>,
  timeoutMs = 3000,
  intervalMs = 25,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) {
      return value;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition.`);
}

async function getFreeTcpPort(exclude: Set<number> = new Set()): Promise<number> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const candidate = await new Promise<number>((resolve, reject) => {
      const server = net.createServer();
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        const port =
          address && typeof address === "object" ? address.port : 0;
        server.close((err) => (err ? reject(err) : resolve(port)));
      });
    });

    if (
      candidate > 0 &&
      !exclude.has(candidate) &&
      (await isPortAvailable(candidate))
    ) {
      return candidate;
    }
  }
  throw new Error("Unable to find an available ephemeral loopback port.");
}

async function createSandboxFixture(): Promise<SandboxFixture> {
  const baseDir = await mkdtemp(path.join(os.tmpdir(), "videlity-dev-ctl-"));
  tempDirs.push(baseDir);

  const stateDir = path.join(baseDir, "state");
  const homeDir = path.join(baseDir, "home");
  const workspaceDir = path.join(baseDir, "workspace");
  const mockWebPath = path.join(baseDir, "mock-web.mjs");
  const pidsFilePath = path.join(baseDir, "mock-web-pids.json");

  await mkdir(homeDir, { recursive: true, mode: 0o700 });
  await mkdir(workspaceDir, { recursive: true, mode: 0o700 });
  await writeFile(mockWebPath, MOCK_WEB_SERVER_SOURCE, {
    encoding: "utf8",
    mode: 0o700,
  });

  activeStateDirs.push({ stateDir, homeDir });

  return {
    baseDir,
    stateDir,
    homeDir,
    workspaceDir,
    mockWebPath,
    pidsFilePath,
  };
}

function runDevSh(
  args: string[],
  fixture: Pick<SandboxFixture, "stateDir" | "homeDir"> & {
    mockWebPath?: string;
    pidsFilePath?: string;
  },
  envOverrides: Record<string, string | undefined> = {},
): Promise<RunResult> {
  const nodeBinDir = path.dirname(process.execPath);
  const resolvedPath = process.env.PATH
    ? `${nodeBinDir}${path.delimiter}${process.env.PATH}`
    : nodeBinDir;

  const env: NodeJS.ProcessEnv = {
    PATH: resolvedPath,
    HOME: fixture.homeDir,
    NODE_ENV: "development",
    NEXT_PUBLIC_SUPABASE_URL: "https://videlity-test.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_safe_test_key",
    OWNER_EMAIL: "owner@videlity.test",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    VIDELITY_DEV_STATE_DIR: fixture.stateDir,
    VIDELITY_DEV_READY_TIMEOUT_MS: "6000",
    VIDELITY_DEV_STOP_TIMEOUT_MS: "2000",
    ...(fixture.mockWebPath
      ? { VIDELITY_DEV_WEB_SCRIPT: fixture.mockWebPath }
      : {}),
    ...(fixture.pidsFilePath
      ? { MOCK_WEB_PIDS_FILE: fixture.pidsFilePath }
      : {}),
    ...envOverrides,
  };

  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete env[key];
    }
  }

  return new Promise((resolve, reject) => {
    const child = spawn(DEV_SH_PATH, args, {
      cwd: REPO_ROOT,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.once("error", reject);
    child.once("close", (code) => {
      resolve({ status: code, stdout, stderr });
    });
  });
}

afterEach(async () => {
  for (const server of openServers.splice(0)) {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  for (const entry of activeStateDirs.splice(0)) {
    for (const service of ["web", "daemon"]) {
      const jsonPath = path.join(entry.stateDir, `${service}.json`);
      if (existsSync(jsonPath)) {
        try {
          const parsed = JSON.parse(await readFile(jsonPath, "utf8")) as {
            pid?: number;
          };
          if (
            typeof parsed.pid === "number" &&
            Number.isInteger(parsed.pid) &&
            parsed.pid > 1 &&
            parsed.pid !== process.pid &&
            parsed.pid !== process.ppid
          ) {
            trackedChildPids.add(parsed.pid);
          }
        } catch {
          // Ignore malformed state files during cleanup.
        }
      }
    }

    if (existsSync(entry.stateDir)) {
      await runDevSh(["stop"], entry).catch(() => {});
    }
  }

  for (const pid of trackedChildPids) {
    if (pid > 1 && pid !== process.pid && pid !== process.ppid) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // Not a process group leader or already exited.
      }
      if (isProcessAlive(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // Already exited.
        }
      }
    }
  }
  trackedChildPids.clear();

  await Promise.all(
    tempDirs
      .splice(0)
      .map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("dev-ctl pure unit helpers", () => {
  const CLEAN_ENV: NodeJS.ProcessEnv = { NODE_ENV: "test" };

  describe("parseDevCtlArgs", () => {
    it("defaults to start with standard ports on empty, 'start', 'run', and flag-only invocations", () => {
      expect(parseDevCtlArgs([], CLEAN_ENV)).toMatchObject({
        command: "start",
        port: DEFAULT_WEB_PORT,
        daemonPort: DEFAULT_DAEMON_PORT,
        withDaemon: false,
        noDaemon: false,
        daemonRoot: null,
        foreground: false,
        explicitPort: false,
      });

      expect(parseDevCtlArgs(["start"], CLEAN_ENV)).toMatchObject({
        command: "start",
        port: DEFAULT_WEB_PORT,
      });

      expect(parseDevCtlArgs(["run", "--port=3105"], CLEAN_ENV)).toMatchObject({
        command: "start",
        port: 3105,
        explicitPort: true,
      });

      expect(
        parseDevCtlArgs(
          ["--port=4200", "--daemon", "--daemon-port=49000"],
          CLEAN_ENV,
        ),
      ).toMatchObject({
        command: "start",
        port: 4200,
        daemonPort: 49000,
        withDaemon: true,
        explicitPort: true,
        explicitDaemonPort: true,
      });
    });

    it("supports --with-daemon, --no-daemon, --daemon-root, --foreground, and PORT env fallback", () => {
      const parsedWithEnv = parseDevCtlArgs(["--with-daemon", "-f"], {
        ...CLEAN_ENV,
        PORT: "3456",
      });
      expect(parsedWithEnv).toMatchObject({
        command: "start",
        port: 3456,
        explicitPort: false,
        withDaemon: true,
        foreground: true,
      });

      const restartNoDaemon = parseDevCtlArgs(
        ["restart", "--no-daemon", "--daemon-root=/tmp/videlity-ws"],
        CLEAN_ENV,
      );
      expect(restartNoDaemon).toMatchObject({
        command: "restart",
        withDaemon: false,
        noDaemon: true,
        daemonRoot: path.resolve("/tmp/videlity-ws"),
        explicitDaemonRoot: true,
      });
    });

    it("parses stop --only=..., logs --lines=..., and help flags", () => {
      expect(parseDevCtlArgs(["stop", "--only=web"], CLEAN_ENV)).toMatchObject({
        command: "stop",
        only: "web",
      });
      expect(
        parseDevCtlArgs(["stop", "--only=daemon"], CLEAN_ENV),
      ).toMatchObject({
        command: "stop",
        only: "daemon",
      });

      expect(
        parseDevCtlArgs(
          ["logs", "--lines=120", "--only=daemon", "--follow"],
          CLEAN_ENV,
        ),
      ).toMatchObject({
        command: "logs",
        lines: 120,
        only: "daemon",
        follow: true,
      });

      expect(parseDevCtlArgs(["--help"], CLEAN_ENV).command).toBe("help");
      expect(parseDevCtlArgs(["start", "-h"], CLEAN_ENV).command).toBe("help");
    });

    it("validates PORT env only on start/restart without explicit --port and ignores invalid PORT on other commands", () => {
      expect(() =>
        parseDevCtlArgs([], { ...CLEAN_ENV, PORT: "abc" }),
      ).toThrow(/Invalid PORT/);
      expect(() =>
        parseDevCtlArgs(["start"], { ...CLEAN_ENV, PORT: "0" }),
      ).toThrow(/Invalid PORT/);
      expect(() =>
        parseDevCtlArgs(["restart"], { ...CLEAN_ENV, PORT: "abc" }),
      ).toThrow(/Invalid PORT/);
      expect(() =>
        parseDevCtlArgs(["restart"], { ...CLEAN_ENV, PORT: "0" }),
      ).toThrow(/Invalid PORT/);

      const invalidPortEnv: NodeJS.ProcessEnv = {
        ...CLEAN_ENV,
        PORT: "invalid",
      };
      expect(parseDevCtlArgs(["stop"], invalidPortEnv)).toMatchObject({
        command: "stop",
      });
      expect(parseDevCtlArgs(["status"], invalidPortEnv)).toMatchObject({
        command: "status",
      });
      expect(
        parseDevCtlArgs(["logs", "--lines=25"], invalidPortEnv),
      ).toMatchObject({
        command: "logs",
        lines: 25,
      });
      expect(
        parseDevCtlArgs(["start", "--port=3100"], invalidPortEnv),
      ).toMatchObject({
        command: "start",
        port: 3100,
        explicitPort: true,
      });
      expect(
        parseDevCtlArgs(["restart", "--port=3100"], invalidPortEnv),
      ).toMatchObject({
        command: "restart",
        port: 3100,
        explicitPort: true,
      });
    });

    it("rejects invalid ports, duplicate port collisions, conflicting flags, and unknown arguments", () => {
      expect(() => parseDevCtlArgs(["--port=0"], CLEAN_ENV)).toThrow(
        /Invalid --port/,
      );
      expect(() => parseDevCtlArgs(["--port=70000"], CLEAN_ENV)).toThrow(
        /Invalid --port/,
      );
      expect(() => parseDevCtlArgs(["--port=abc"], CLEAN_ENV)).toThrow(
        /Invalid --port/,
      );
      expect(() => parseDevCtlArgs(["--daemon-port=-5"], CLEAN_ENV)).toThrow(
        /Invalid --daemon-port/,
      );
      expect(() =>
        parseDevCtlArgs([], { ...CLEAN_ENV, PORT: "99999" }),
      ).toThrow(/Invalid PORT/);

      expect(() =>
        parseDevCtlArgs(
          ["start", "--daemon", "--port=4000", "--daemon-port=4000"],
          CLEAN_ENV,
        ),
      ).toThrow(/must not be equal/);

      expect(() =>
        parseDevCtlArgs(["restart", "--daemon", "--no-daemon"], CLEAN_ENV),
      ).toThrow(/Cannot combine --daemon and --no-daemon/);

      expect(() => parseDevCtlArgs(["stop", "--only=db"], CLEAN_ENV)).toThrow(
        /Expected "web" or "daemon"/,
      );
      expect(() => parseDevCtlArgs(["logs", "--lines=0"], CLEAN_ENV)).toThrow(
        /Expected a positive integer/,
      );
      expect(() => parseDevCtlArgs(["deploy"], CLEAN_ENV)).toThrow(
        /Unknown command/,
      );
      expect(() => parseDevCtlArgs(["start", "--bogus"], CLEAN_ENV)).toThrow(
        /Unknown flag/,
      );
      expect(() =>
        parseDevCtlArgs(["status", "--port=3000"], CLEAN_ENV),
      ).toThrow(/Unknown flag/);
    });
  });

  describe("redactSensitiveLogText and createRedactingLineTransform", () => {
    it("redacts pairing tokens, sb_secret_ keys, env assignments, JSON/colon-quoted secrets, and AIza keys", () => {
      const fakeToken = "a1b2c3d4".repeat(8);
      const fakeSbSecret = "sb_secret_unit_test_credential_value_99";
      const standaloneGoogleKey = "AIzaSyStandaloneGoogleApiKey9876543210";
      const input = [
        "URL: http://127.0.0.1:47821",
        `Pairing token: ${fakeToken}`,
        `Leaked key: ${fakeSbSecret}`,
        "SUPABASE_SECRET_KEY=top_secret_supabase_value",
        "GEMINI_API_KEY = env_gemini_secret_value",
        '{"SUPABASE_SECRET_KEY": "json_supabase_secret_value"}',
        "GEMINI_API_KEY: 'quoted_colon_gemini_secret'",
        `Standalone Google token: ${standaloneGoogleKey}`,
        "Public key ok: sb_publishable_visible_value",
      ].join("\n");

      const output = redactSensitiveLogText(input);

      expect(output).toContain(
        "Pairing token: [REDACTED - read ~/.videlity-daemon/token]",
      );
      expect(output).toContain("[REDACTED_SUPABASE_SECRET]");
      expect(output).toContain("SUPABASE_SECRET_KEY=[REDACTED]");
      expect(output).toContain("GEMINI_API_KEY = [REDACTED]");
      expect(output).toContain('{"SUPABASE_SECRET_KEY": [REDACTED]}');
      expect(output).toContain("GEMINI_API_KEY: [REDACTED]");
      expect(output).toContain("[REDACTED_GEMINI_KEY]");
      expect(output).toContain("sb_publishable_visible_value");

      expect(output).not.toContain(fakeToken);
      expect(output).not.toContain(fakeSbSecret);
      expect(output).not.toContain("top_secret_supabase_value");
      expect(output).not.toContain("env_gemini_secret_value");
      expect(output).not.toContain("json_supabase_secret_value");
      expect(output).not.toContain("quoted_colon_gemini_secret");
      expect(output).not.toContain(standaloneGoogleKey);
    });

    it("redacts secrets cleanly across stream chunk boundaries and >150ms mid-line pauses", async () => {
      const emitted: string[] = [];
      const transform = createRedactingLineTransform((chunk: string) => {
        emitted.push(chunk);
      });

      const delayedToken = "f0e1d2c3".repeat(8);
      transform.push("Pairing token: ");
      // Wait >150ms mid-line to verify no timer flush splits the prefix from the token.
      await sleep(165);
      expect(emitted).toHaveLength(0);
      transform.push(`${delayedToken}\n`);

      expect(emitted.join("")).toBe(
        "Pairing token: [REDACTED - read ~/.videlity-daemon/token]\n",
      );
      expect(emitted.join("")).not.toContain(delayedToken);

      const tokenPartA = "deadbeef0123456789abcdef";
      const tokenPartB = "0123456789abcdef0123456789abcdef01234567";
      const fullToken = `${tokenPartA}${tokenPartB}`;
      const splitGoogleKeyA = "AIzaSySplitChunk";
      const splitGoogleKeyB = "GoogleKey987654321012345";

      transform.push(`Booting daemon...\nPairing token: ${tokenPartA}`);
      transform.push(`${tokenPartB}\nEnv check sb_sec`);
      transform.push(
        Buffer.from(
          'ret_split_across_chunks_123 and {"SUPABASE_SECRET_KEY": "split_supa',
          "utf8",
        ),
      );
      transform.push(
        `_val"}\nGEMINI_API_KEY: 'split_gemini_colon' and ${splitGoogleKeyA}`,
      );
      await sleep(160);
      transform.push(splitGoogleKeyB);
      transform.flush();

      const combined = emitted.join("");
      expect(combined).toContain(
        "Pairing token: [REDACTED - read ~/.videlity-daemon/token]",
      );
      expect(combined).toContain("[REDACTED_SUPABASE_SECRET]");
      expect(combined).toContain('{"SUPABASE_SECRET_KEY": [REDACTED]}');
      expect(combined).toContain("GEMINI_API_KEY: [REDACTED]");
      expect(combined).toContain("[REDACTED_GEMINI_KEY]");

      expect(combined).not.toContain(fullToken);
      expect(combined).not.toContain(tokenPartA);
      expect(combined).not.toContain("sb_secret_split_across_chunks_123");
      expect(combined).not.toContain("split_supa_val");
      expect(combined).not.toContain("split_gemini_colon");
      expect(combined).not.toContain(`${splitGoogleKeyA}${splitGoogleKeyB}`);
    });
  });
});

describe("./dev.sh subprocess lifecycle", () => {
  it(
    "manages start, permissions, status, idempotency, redacted logs, and full process-group stop",
    async () => {
      const fixture = await createSandboxFixture();
      const freePort = await getFreeTcpPort();

      const startResult = await runDevSh(
        ["start", `--port=${freePort}`],
        fixture,
      );
      expect(startResult.status).toBe(0);
      expect(startResult.stdout).toContain(`http://localhost:${freePort}`);

      // Verify 0700 state directory and 0600 state/log file permissions.
      const stateDirStat = await stat(fixture.stateDir);
      const webJsonPath = path.join(fixture.stateDir, "web.json");
      const webLogPath = path.join(fixture.stateDir, "web.log");
      const webJsonStat = await stat(webJsonPath);
      const webLogStat = await stat(webLogPath);

      expect(stateDirStat.mode & 0o777).toBe(0o700);
      expect(webJsonStat.mode & 0o777).toBe(0o600);
      expect(webLogStat.mode & 0o777).toBe(0o600);

      const webRecord = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
        port: number;
      };
      const mockPids = await waitFor(async () => {
        if (!existsSync(fixture.pidsFilePath)) return null;
        return JSON.parse(await readFile(fixture.pidsFilePath, "utf8")) as {
          webPid: number;
          workerPid: number;
        };
      });

      trackChildPid(webRecord.pid);
      trackChildPid(mockPids.webPid);
      trackChildPid(mockPids.workerPid);

      expect(isProcessAlive(webRecord.pid)).toBe(true);
      expect(isProcessAlive(mockPids.webPid)).toBe(true);
      expect(isProcessAlive(mockPids.workerPid)).toBe(true);

      // "./dev.sh status" exits 0 and reports running.
      const statusRunning = await runDevSh(["status"], fixture);
      expect(statusRunning.status).toBe(0);
      expect(statusRunning.stdout).toContain("web: running");
      expect(statusRunning.stdout).toContain(`http://localhost:${freePort}`);

      // Second "./dev.sh start" is idempotent and does not spawn a duplicate server.
      const secondStart = await runDevSh(
        ["start", `--port=${freePort}`],
        fixture,
      );
      expect(secondStart.status).toBe(0);
      expect(secondStart.stdout).toContain("web is already running");

      const webRecordAfterSecondStart = JSON.parse(
        await readFile(webJsonPath, "utf8"),
      ) as { pid: number };
      const mockPidsAfterSecondStart = JSON.parse(
        await readFile(fixture.pidsFilePath, "utf8"),
      ) as { webPid: number; workerPid: number };
      expect(webRecordAfterSecondStart.pid).toBe(webRecord.pid);
      expect(mockPidsAfterSecondStart.webPid).toBe(mockPids.webPid);
      expect(mockPidsAfterSecondStart.workerPid).toBe(mockPids.workerPid);

      // Wait for mock web log lines to flush and verify "./dev.sh logs" redaction.
      await waitFor(async () => {
        const content = await readFile(webLogPath, "utf8");
        return content.includes("GEMINI_API_KEY=") ? content : null;
      });

      const logsResult = await runDevSh(["logs"], fixture);
      expect(logsResult.status).toBe(0);
      expect(logsResult.stdout).toContain(
        `Mock web server listening on http://127.0.0.1:${freePort}`,
      );
      expect(logsResult.stdout).toContain("[REDACTED_SUPABASE_SECRET]");
      expect(logsResult.stdout).toContain("SUPABASE_SECRET_KEY=[REDACTED]");
      expect(logsResult.stdout).toContain("GEMINI_API_KEY=[REDACTED]");
      expect(logsResult.stdout).not.toContain("sb_secret_mock_log_leak_987654321");
      expect(logsResult.stdout).not.toContain("mock_supabase_secret_val");
      expect(logsResult.stdout).not.toContain("mock_gemini_secret_val");

      // "./dev.sh stop" terminates supervisor, web server, AND child worker process.
      const stopResult = await runDevSh(["stop"], fixture);
      expect(stopResult.status).toBe(0);
      expect(stopResult.stdout).toContain("web: stopped");

      await waitFor(
        async () =>
          !isProcessAlive(webRecord.pid) &&
          !isProcessAlive(mockPids.webPid) &&
          !isProcessAlive(mockPids.workerPid),
      );
      expect(existsSync(webJsonPath)).toBe(false);

      // "./dev.sh status" exits 1 when stopped.
      const statusStopped = await runDevSh(["status"], fixture);
      expect(statusStopped.status).toBe(1);
      expect(statusStopped.stdout).toContain("web: stopped");

      // Second "./dev.sh stop" is idempotent and exits 0.
      const secondStop = await runDevSh(["stop"], fixture);
      expect(secondStop.status).toBe(0);
      expect(secondStop.stdout).toContain("web: already stopped");
    },
    15000,
  );

  it("refuses to kill an unrelated live PID with a mismatched marker and cleans up stale state", async () => {
    const fixture = await createSandboxFixture();
    await mkdir(fixture.stateDir, { recursive: true, mode: 0o700 });
    await chmod(fixture.stateDir, 0o700);

    const webJsonPath = path.join(fixture.stateDir, "web.json");
    const fakeState = {
      service: "web",
      pid: process.pid,
      marker: randomBytes(16).toString("hex"),
      port: 3999,
      url: "http://localhost:3999",
      logPath: path.join(fixture.stateDir, "web.log"),
      startedAt: new Date().toISOString(),
      usesDefaultNext: false,
      daemonRoot: null,
    };
    await writeFile(webJsonPath, JSON.stringify(fakeState, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });

    const stopResult = await runDevSh(["stop"], fixture);
    expect(stopResult.status).toBe(0);
    expect(stopResult.stdout).toContain("cleaned stale state");
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(existsSync(webJsonPath)).toBe(false);
  });

  it("rejects starting when the target TCP port is already occupied", async () => {
    const fixture = await createSandboxFixture();
    const blocker = net.createServer();
    openServers.push(blocker);

    const occupiedPort = await new Promise<number>((resolve, reject) => {
      blocker.once("error", reject);
      blocker.listen(0, "127.0.0.1", () => {
        const address = blocker.address();
        resolve(address && typeof address === "object" ? address.port : 0);
      });
    });

    const startResult = await runDevSh(
      ["start", `--port=${occupiedPort}`],
      fixture,
    );
    expect(startResult.status).not.toBe(0);
    expect(startResult.stderr).toContain(String(occupiedPort));
    expect(startResult.stderr).toMatch(/already in use/i);
    expect(existsSync(path.join(fixture.stateDir, "web.json"))).toBe(false);
  });

  it("propagates environment guard failure without printing leaked secrets or spawning services", async () => {
    const fixture = await createSandboxFixture();
    const freePort = await getFreeTcpPort();
    const fakeSecret = "sb_secret_fake_leak";

    const startResult = await runDevSh(
      ["start", `--port=${freePort}`],
      fixture,
      {
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: fakeSecret,
      },
    );

    expect(startResult.status).toBe(1);
    expect(startResult.stderr).toContain(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
    expect(startResult.stdout + startResult.stderr).not.toContain(fakeSecret);
    expect(existsSync(path.join(fixture.stateDir, "web.json"))).toBe(false);
    expect(existsSync(fixture.pidsFilePath)).toBe(false);
  });

  it(
    "starts and stops both web and companion daemon with isolated HOME and redacted pairing token logs",
    async () => {
      const fixture = await createSandboxFixture();
      const freeWebPort = await getFreeTcpPort();
      const freeDaemonPort = await getFreeTcpPort(new Set([freeWebPort]));

      const startResult = await runDevSh(
        [
          "start",
          `--port=${freeWebPort}`,
          "--daemon",
          `--daemon-port=${freeDaemonPort}`,
          `--daemon-root=${fixture.workspaceDir}`,
        ],
        fixture,
      );
      expect(startResult.status).toBe(0);

      const webJsonPath = path.join(fixture.stateDir, "web.json");
      const daemonJsonPath = path.join(fixture.stateDir, "daemon.json");
      const daemonLogPath = path.join(fixture.stateDir, "daemon.log");

      const webRecord = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
      };
      trackChildPid(webRecord.pid);
      const daemonRecord = JSON.parse(
        await readFile(daemonJsonPath, "utf8"),
      ) as { pid: number };
      trackChildPid(daemonRecord.pid);

      // Token must be written inside isolated HOME, never touching developer's real home.
      const tokenPath = path.join(
        fixture.homeDir,
        ".videlity-daemon",
        "token",
      );
      const tokenStat = await stat(tokenPath);
      expect(tokenStat.mode & 0o777).toBe(0o600);
      const rawToken = (await readFile(tokenPath, "utf8")).trim();
      expect(rawToken).toMatch(/^[0-9a-f]{64}$/i);

      // Verify web HTTP server and daemon /health (including localhost & 127.0.0.1 CORS origins).
      const webResponse = await fetch(`http://127.0.0.1:${freeWebPort}/`);
      expect(webResponse.status).toBe(200);

      const canonicalWorkspace = await realpath(fixture.workspaceDir);
      for (const expectedOrigin of [
        `http://localhost:${freeWebPort}`,
        `http://127.0.0.1:${freeWebPort}`,
      ]) {
        const healthResponse = await fetch(
          `http://127.0.0.1:${freeDaemonPort}/health`,
          {
            headers: {
              Origin: expectedOrigin,
              Authorization: `Bearer ${rawToken}`,
            },
          },
        );
        expect(healthResponse.status).toBe(200);
        expect(healthResponse.headers.get("access-control-allow-origin")).toBe(
          expectedOrigin,
        );
        const healthPayload = (await healthResponse.json()) as {
          ok: boolean;
          requiresPairing: boolean;
          rootDir: string;
        };
        expect(healthPayload.ok).toBe(true);
        expect(healthPayload.requiresPairing).toBe(false);
        expect(healthPayload.rootDir).toBe(canonicalWorkspace);
      }

      // Verify daemon.log contains "[REDACTED" and NEVER contains the raw 64-hex token.
      const daemonLogText = await waitFor(async () => {
        const content = await readFile(daemonLogPath, "utf8");
        return content.includes("Pairing token:") ? content : null;
      });
      const daemonLogStat = await stat(daemonLogPath);
      expect(daemonLogStat.mode & 0o777).toBe(0o600);
      expect(daemonLogText).toContain("[REDACTED");
      expect(daemonLogText).not.toContain(rawToken);

      const daemonLogsCmd = await runDevSh(
        ["logs", "--only=daemon"],
        fixture,
      );
      expect(daemonLogsCmd.status).toBe(0);
      expect(daemonLogsCmd.stdout).toContain("[REDACTED");
      expect(daemonLogsCmd.stdout).not.toContain(rawToken);

      // Stop both services cleanly.
      const stopResult = await runDevSh(["stop"], fixture);
      expect(stopResult.status).toBe(0);

      await waitFor(
        async () =>
          !isProcessAlive(webRecord.pid) && !isProcessAlive(daemonRecord.pid),
      );

      const finalStatus = await runDevSh(["status"], fixture);
      expect(finalStatus.status).toBe(1);
      expect(finalStatus.stdout).toContain("web: stopped");
      expect(finalStatus.stdout).toContain("daemon: stopped");
    },
    15000,
  );

  it(
    "preserves running daemon config across ./dev.sh restart, honors --no-daemon, and rejects conflicting start --port",
    async () => {
      const fixture = await createSandboxFixture();
      const webPort = await getFreeTcpPort();
      const daemonPort = await getFreeTcpPort(new Set([webPort]));
      const conflictingPort = await getFreeTcpPort(
        new Set([webPort, daemonPort]),
      );

      const startResult = await runDevSh(
        [
          "start",
          `--port=${webPort}`,
          "--daemon",
          `--daemon-port=${daemonPort}`,
          `--daemon-root=${fixture.workspaceDir}`,
        ],
        fixture,
      );
      expect(startResult.status).toBe(0);

      const webJsonPath = path.join(fixture.stateDir, "web.json");
      const daemonJsonPath = path.join(fixture.stateDir, "daemon.json");
      const initialWeb = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
        port: number;
      };
      trackChildPid(initialWeb.pid);
      const initialDaemon = JSON.parse(
        await readFile(daemonJsonPath, "utf8"),
      ) as {
        pid: number;
        port: number;
        daemonRoot: string | null;
      };
      trackChildPid(initialDaemon.pid);

      // Passing a conflicting explicit --port to "./dev.sh start" while web is running exits 1.
      const conflictStart = await runDevSh(
        ["start", `--port=${conflictingPort}`],
        fixture,
      );
      expect(conflictStart.status).toBe(1);
      expect(conflictStart.stderr).toContain(`--port=${conflictingPort}`);
      expect(isProcessAlive(initialWeb.pid)).toBe(true);

      // "./dev.sh restart" preserves web port and running daemon (including custom port & root).
      const restartResult = await runDevSh(["restart"], fixture);
      expect(restartResult.status).toBe(0);

      const restartedWeb = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
        port: number;
      };
      trackChildPid(restartedWeb.pid);
      const restartedDaemon = JSON.parse(
        await readFile(daemonJsonPath, "utf8"),
      ) as {
        pid: number;
        port: number;
        daemonRoot: string | null;
      };
      trackChildPid(restartedDaemon.pid);

      expect(restartedWeb.pid).not.toBe(initialWeb.pid);
      expect(restartedWeb.port).toBe(webPort);
      expect(restartedDaemon.pid).not.toBe(initialDaemon.pid);
      expect(restartedDaemon.port).toBe(daemonPort);
      expect(isProcessAlive(initialWeb.pid)).toBe(false);
      expect(isProcessAlive(initialDaemon.pid)).toBe(false);

      const tokenPath = path.join(
        fixture.homeDir,
        ".videlity-daemon",
        "token",
      );
      const rawToken = (await readFile(tokenPath, "utf8")).trim();
      const canonicalWorkspace = await realpath(fixture.workspaceDir);

      for (const origin of [
        `http://localhost:${webPort}`,
        `http://127.0.0.1:${webPort}`,
      ]) {
        const healthRes = await fetch(
          `http://127.0.0.1:${daemonPort}/health`,
          {
            headers: {
              Origin: origin,
              Authorization: `Bearer ${rawToken}`,
            },
          },
        );
        expect(healthRes.status).toBe(200);
        expect(healthRes.headers.get("access-control-allow-origin")).toBe(
          origin,
        );
        const body = (await healthRes.json()) as {
          ok: boolean;
          rootDir: string;
        };
        expect(body.ok).toBe(true);
        expect(body.rootDir).toBe(canonicalWorkspace);
      }

      // "./dev.sh restart --no-daemon" stops daemon while restarting web cleanly.
      const restartNoDaemon = await runDevSh(
        ["restart", "--no-daemon"],
        fixture,
      );
      expect(restartNoDaemon.status).toBe(0);

      const webOnlyRecord = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
        port: number;
      };
      trackChildPid(webOnlyRecord.pid);

      expect(webOnlyRecord.pid).not.toBe(restartedWeb.pid);
      expect(webOnlyRecord.port).toBe(webPort);
      expect(existsSync(daemonJsonPath)).toBe(false);
      expect(isProcessAlive(restartedDaemon.pid)).toBe(false);

      const webCheck = await fetch(`http://127.0.0.1:${webPort}/`);
      expect(webCheck.status).toBe(200);

      const statusAfterNoDaemon = await runDevSh(["status"], fixture);
      expect(statusAfterNoDaemon.status).toBe(0);
      expect(statusAfterNoDaemon.stdout).toContain("web: running");
      expect(statusAfterNoDaemon.stdout).toContain("daemon: stopped");

      const stopResult = await runDevSh(["stop"], fixture);
      expect(stopResult.status).toBe(0);
    },
    20000,
  );

  it(
    "reaps orphan grandchild worker processes when the primary web process crashes on its own",
    async () => {
      const fixture = await createSandboxFixture();
      const freePort = await getFreeTcpPort();

      const startResult = await runDevSh(
        ["start", `--port=${freePort}`],
        fixture,
      );
      expect(startResult.status).toBe(0);

      const webJsonPath = path.join(fixture.stateDir, "web.json");
      const webRecord = JSON.parse(await readFile(webJsonPath, "utf8")) as {
        pid: number;
      };
      const mockPids = await waitFor(async () => {
        if (!existsSync(fixture.pidsFilePath)) return null;
        return JSON.parse(await readFile(fixture.pidsFilePath, "utf8")) as {
          webPid: number;
          workerPid: number;
        };
      });

      trackChildPid(webRecord.pid);
      trackChildPid(mockPids.webPid);
      trackChildPid(mockPids.workerPid);

      expect(isProcessAlive(webRecord.pid)).toBe(true);
      expect(isProcessAlive(mockPids.webPid)).toBe(true);
      expect(isProcessAlive(mockPids.workerPid)).toBe(true);

      // Kill ONLY the primary mock web child abruptly with SIGKILL (without calling
      // "./dev.sh stop"), leaving its grandchild worker orphaned unless runSupervisor reaps it.
      process.kill(mockPids.webPid, "SIGKILL");

      // Supervisor cleanupAndExit must terminate the orphan grandchild worker and exit.
      await waitFor(
        async () =>
          !isProcessAlive(mockPids.webPid) &&
          !isProcessAlive(mockPids.workerPid) &&
          !isProcessAlive(webRecord.pid),
        5000,
      );

      const statusAfterCrash = await runDevSh(["status"], fixture);
      expect(statusAfterCrash.status).toBe(1);
      expect(statusAfterCrash.stdout).toContain("web: stopped");
      expect(existsSync(webJsonPath)).toBe(false);
    },
    15000,
  );
});
