#!/usr/bin/env node
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";

/** Transfer only to the owner's pinned Supabase origin, never an arbitrary URL
 * from a brief. Capabilities enter through stdin/in-memory arguments, not argv. */
export async function uploadPreparedFile(
  filename,
  ticket,
  storageOrigin,
  fetchImpl = fetch,
) {
  const origin = new URL(storageOrigin);
  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("Configure the trusted HTTPS Supabase storage origin.");
  const target = new URL(ticket.signedUrl);
  // Persisted bucket identity is unchanged by the Videlity rebrand.
  const expectedPath = `/storage/v1/object/upload/sign/shortforge-assets/${ticket.path.split("/").map(encodeURIComponent).join("/")}`;
  if (
    target.origin !== origin.origin ||
    target.pathname !== expectedPath ||
    target.username ||
    target.password ||
    target.hash ||
    !target.searchParams.get("token")
  )
    throw new Error(
      "The upload target does not match the trusted storage origin and prepared file path.",
    );
  if (
    !Number.isSafeInteger(ticket.size) ||
    ticket.size < 1 ||
    ticket.size > 104857600 ||
    typeof ticket.mimeType !== "string" ||
    !ticket.mimeType ||
    /[\r\n]/.test(ticket.mimeType) ||
    !Number.isFinite(Date.parse(ticket.expiresAt)) ||
    Date.parse(ticket.expiresAt) <= Date.now()
  )
    throw new Error("The upload ticket is invalid or expired.");
  const file = await stat(filename);
  if (!file.isFile() || file.size !== ticket.size)
    throw new Error(
      "The selected local file does not match the prepared byte size.",
    );
  const stream = createReadStream(filename);
  try {
    const response = await fetchImpl(target, {
      method: "PUT",
      headers: {
        "Content-Type": ticket.mimeType,
        "Content-Length": String(ticket.size),
        "x-upsert": "false",
      },
      body: stream,
      duplex: "half",
      redirect: "error",
      signal: AbortSignal.timeout(300000),
    });
    if (!response.ok)
      throw new Error(
        `Storage rejected the upload (HTTP ${response.status}). Keep the upload ID and retry or discard it in Videlity.`,
      );
  } finally {
    stream.destroy();
  }
  return {
    uploaded: true,
    uploadId: ticket.uploadId,
    resourceId: ticket.resourceId,
    next: "Call finalize_result_upload to verify and archive the actual stored file.",
  };
}

async function main() {
  const args = process.argv.slice(2);
  const filename = args.find((value) => !value.startsWith("--"));
  let storageOrigin;
  try {
    storageOrigin = JSON.parse(
      await readFile(new URL("./storage-config.json", import.meta.url), "utf8"),
    ).storageOrigin;
  } catch {
    /* Source checkout: require an explicit trusted origin. */
  }
  const explicit = args
    .find((value) => value.startsWith("--storage-origin="))
    ?.slice("--storage-origin=".length);
  if (
    storageOrigin &&
    explicit &&
    new URL(storageOrigin).origin !== new URL(explicit).origin
  )
    throw new Error(
      "The override does not match this plugin's pinned storage origin.",
    );
  storageOrigin ||= explicit;
  if (!filename || !storageOrigin)
    throw new Error(
      "Usage: upload-result.mjs /absolute/path/to/result.mp4 --storage-origin=https://your-project.supabase.co < prepared-ticket.json. The packaged plugin already pins its trusted storage origin.",
    );
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (Buffer.byteLength(input) > 32768)
      throw new Error("Upload ticket input is too large.");
  }
  const parsed = JSON.parse(input);
  const ticket = parsed.upload || parsed;
  const result = await uploadPreparedFile(filename, ticket, storageOrigin);
  process.stdout.write(JSON.stringify(result) + "\n");
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main().catch(() => {
    process.stderr.write(
      "Upload failed. Check the trusted origin, ticket expiry, exact file size, network, and storage permissions. No capability values were printed. Retry or discard this upload before requesting a new one.\n",
    );
    process.exitCode = 1;
  });
}
