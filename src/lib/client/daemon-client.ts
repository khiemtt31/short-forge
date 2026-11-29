"use client";

import type { CapCutHandoffManifest, Workspace } from "@/lib/domain";

export type DaemonHealth = {
  ok: boolean;
  requiresPairing?: boolean;
  rootDir: string | null;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
};

export type DaemonMediaInfo = {
  relativePath: string;
  size: number;
  checksumSha256: string;
  durationMs?: number;
  resolution?: string;
  fps?: number;
  mimeType?: string;
};

export type DaemonMediaFile = {
  relativePath: string;
  size: number;
  modifiedAt: string;
};

export type DaemonJob = {
  id: string;
  kind: "proxy" | "rough_cut";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  message: string;
  outputRelativePath?: string;
  thumbnailRelativePath?: string;
  error?: string;
};

export type CapCutExportResult = {
  exportRelativePath: string;
  copiedFiles: string[];
  missingFiles: { title: string; reason: string }[];
};

export function normalizeDaemonUrl(url: string): string {
  const parsed = new URL(url.trim());
  if (
    parsed.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(parsed.hostname)
  ) {
    throw new Error(
      "The Local Companion Daemon must run on loopback (http://127.0.0.1:47821).",
    );
  }
  return parsed.origin;
}

async function daemonFetch<T>(
  baseUrl: string,
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
  const origin = normalizeDaemonUrl(baseUrl);
  const response = await fetch(`${origin}${path}`, {
    ...options,
    cache: "no-store",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      payload.error || `Local daemon request failed (${response.status}).`,
    );
  }
  return payload as T;
}

export async function checkDaemonHealth(
  baseUrl: string,
  token = "",
): Promise<DaemonHealth> {
  return daemonFetch<DaemonHealth>(baseUrl, "/health", token);
}

export async function readDaemonWorkspace(
  baseUrl: string,
  token: string,
): Promise<{ state: Workspace; baseRevision: number; updatedAt: string } | null> {
  try {
    return await daemonFetch(baseUrl, "/workspace", token);
  } catch {
    return null;
  }
}

export async function writeDaemonWorkspace(
  baseUrl: string,
  token: string,
  payload: { state: Workspace; baseRevision: number; dirtyLocal: boolean },
): Promise<void> {
  await daemonFetch(baseUrl, "/workspace", token, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function listDaemonMedia(
  baseUrl: string,
  token: string,
): Promise<DaemonMediaFile[]> {
  const data = await daemonFetch<{ files: DaemonMediaFile[] }>(
    baseUrl,
    "/media/list",
    token,
  );
  return data.files;
}

export async function indexDaemonMedia(
  baseUrl: string,
  token: string,
  relativePath: string,
): Promise<DaemonMediaInfo> {
  return daemonFetch<DaemonMediaInfo>(baseUrl, "/media/index", token, {
    method: "POST",
    body: JSON.stringify({ relativePath }),
  });
}

export async function fetchDaemonMediaBlobUrl(
  baseUrl: string,
  token: string,
  relativePath: string,
  signal?: AbortSignal,
): Promise<string> {
  const origin = normalizeDaemonUrl(baseUrl);
  const response = await fetch(
    `${origin}/media/stream?path=${encodeURIComponent(relativePath)}`,
    {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(`Could not load local media (${response.status}).`);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function startDaemonProxyJob(
  baseUrl: string,
  token: string,
  relativePath: string,
  episodeId: string,
): Promise<DaemonJob> {
  const data = await daemonFetch<{ job: DaemonJob }>(
    baseUrl,
    "/jobs/proxy",
    token,
    {
      method: "POST",
      body: JSON.stringify({ relativePath, episodeId }),
    },
  );
  return data.job;
}

export async function startDaemonRoughCutJob(
  baseUrl: string,
  token: string,
  payload: {
    episodeId: string;
    clips: {
      relativePath: string;
      track?: "video" | "overlay" | "audio";
      inMs: number;
      outMs: number;
      volume?: number;
    }[];
    outputName: string;
  },
): Promise<DaemonJob> {
  const data = await daemonFetch<{ job: DaemonJob }>(
    baseUrl,
    "/jobs/render-rough-cut",
    token,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return data.job;
}

export async function getDaemonJobStatus(
  baseUrl: string,
  token: string,
  jobId: string,
): Promise<DaemonJob> {
  const data = await daemonFetch<{ job: DaemonJob }>(
    baseUrl,
    `/jobs/${encodeURIComponent(jobId)}`,
    token,
  );
  return data.job;
}

export async function cancelDaemonJob(
  baseUrl: string,
  token: string,
  jobId: string,
): Promise<void> {
  await daemonFetch(baseUrl, `/jobs/${encodeURIComponent(jobId)}/cancel`, token, {
    method: "POST",
  });
}

export async function exportDaemonCapCutPackage(
  baseUrl: string,
  token: string,
  episodeId: string,
  manifest: CapCutHandoffManifest,
): Promise<CapCutExportResult> {
  return daemonFetch<CapCutExportResult>(
    baseUrl,
    "/jobs/export-capcut",
    token,
    {
      method: "POST",
      body: JSON.stringify({ episodeId, manifest }),
    },
  );
}
