#!/usr/bin/env node
import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;

// Use the same file priority and $VARIABLE expansion as Next.js, including
// production-specific files. Never print loaded values or parser payloads.
const mode =
  process.argv.find((value) => value.startsWith("--mode="))?.slice(7) ||
  process.env.NODE_ENV ||
  "development";
if (!["development", "production", "test"].includes(mode))
  throw new Error("Environment mode must be development, production, or test.");
process.env.NODE_ENV = mode;
let loadFailed = false;
loadEnvConfig(process.cwd(), mode === "development", {
  info: () => {},
  error: () => {
    loadFailed = true;
  },
});
if (loadFailed) {
  console.error(
    "An environment file could not be parsed. Check it locally; values were not printed.",
  );
  process.exit(1);
}
const flags = new Set(process.argv.slice(2));
const requiredCloud = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "OWNER_EMAIL",
  "NEXT_PUBLIC_APP_URL",
];
const requiredCompanion = [...requiredCloud, "SUPABASE_SECRET_KEY"];
const required = flags.has("--require-companion")
  ? requiredCompanion
  : requiredCloud;
const placeholder = (value) =>
  !value?.trim() ||
  /your[-_ ]|example\.(com|org)|replace[-_ ]|placeholder|changeme/i.test(value);
const missing = required.filter((name) => placeholder(process.env[name]));
const errors = [];
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_APP_URL"]) {
  const raw = process.env[name]?.trim();
  if (!raw || placeholder(raw)) continue;
  try {
    const url = new URL(raw);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (
      (url.protocol !== "https:" &&
        !(
          name === "NEXT_PUBLIC_APP_URL" &&
          local &&
          url.protocol === "http:"
        )) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/"
    )
      errors.push(
        `${name}: use an HTTPS origin (HTTP loopback is allowed for the local app).`,
      );
  } catch {
    errors.push(`${name}: invalid URL.`);
  }
}
const approvedEmails = (process.env.OWNER_EMAIL || "")
  .split(/[,\n;\s]+/)
  .map((email) => email.trim())
  .filter(Boolean);
if (
  approvedEmails.length &&
  approvedEmails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
)
  errors.push(
    "OWNER_EMAIL: enter one or more email addresses separated by commas.",
  );
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
let privilegedPublicKey = publicKey.startsWith("sb_secret_");
try {
  // Decode only to reject a misplaced legacy service_role key. This is not
  // token verification and never authorizes anything or prints the payload.
  const payload = JSON.parse(
    Buffer.from(publicKey.split(".")[1] ?? "", "base64url").toString("utf8"),
  );
  privilegedPublicKey ||= payload.role === "service_role";
} catch {
  /* Publishable keys are normally opaque, not JWTs. */
}
if (privilegedPublicKey)
  errors.push(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: a server secret was placed in a public variable. Replace it and rotate the exposed secret.",
  );
if (missing.length) console.log(`Unconfigured: ${missing.join(", ")}.`);
for (const error of errors) console.error(error);
if (missing.length || errors.length) {
  console.log(
    "Read .virtual.env and docs/environment.md. Credential values were not printed.",
  );
    if (
      mode === "production" ||
      flags.has("--require-cloud") ||
      flags.has("--require-companion") ||
      errors.length
    )
    process.exitCode = 1;
  else
    console.log(
      "Only the sign-in/setup boundary is available. Cloud setup has not been verified.",
    );
} else {
  console.log(
    `${flags.has("--require-companion") ? "Companion" : "Cloud"} environment shape is valid. Verify the database migration, provider settings, OAuth audience, and live authorization separately.`,
  );
}
