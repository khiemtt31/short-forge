import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(
  new URL("../../scripts/check-env.mjs", import.meta.url),
);
const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});
async function directory() {
  const path = await mkdtemp(join(tmpdir(), "shortforge-env-test-"));
  directories.push(path);
  return path;
}
function check(cwd: string, args: string[] = []) {
  return spawnSync(process.execPath, [script, "--mode=production", ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH, NODE_ENV: "production" },
  });
}
describe("build-time environment guard", () => {
  it("allows the intentional unconfigured demo but fails strict cloud setup", async () => {
    const path = await directory();
    expect(check(path).status).toBe(0);
    expect(check(path, ["--require-cloud"]).status).toBe(1);
  });
  it("blocks a misplaced secret in a production-specific file without printing it", async () => {
    const path = await directory();
    const secret = "sb_secret_test_value_not_a_real_credential";
    await writeFile(
      join(path, ".env.production.local"),
      `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${secret}\n`,
    );
    const result = check(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("server secret");
    expect(result.stdout + result.stderr).not.toContain(secret);
  });
  it("checks expanded values rather than allowing a secret hidden behind an env reference", async () => {
    const path = await directory();
    const secret = "sb_secret_expansion_fixture_not_a_real_credential";
    await writeFile(
      join(path, ".env.production"),
      `SUPABASE_SECRET_KEY=${secret}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$SUPABASE_SECRET_KEY\n`,
    );
    const result = check(path);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("server secret");
    expect(result.stdout + result.stderr).not.toContain(secret);
  });
});
