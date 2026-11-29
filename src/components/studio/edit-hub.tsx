"use client";

import {
  ArrowRight,
  AudioLines,
  Check,
  Film,
  FolderSync,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Link2,
  LoaderCircle,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Server,
  Square,
  FileText,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import type { DaemonJob, DaemonMediaFile } from "@/lib/client/daemon-client";
import { useStudio } from "@/lib/client/studio-provider";
import {
  binCategories,
  formatScopes,
  getResourceBinCategory,
  getResourceFormatScope,
  resourceSchema,
  videoFormatSettings,
  type BinCategory,
  type Episode,
  type FormatScope,
  type Resource,
  type RoughCutClip,
} from "@/lib/domain";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorMessage,
  SectionHeading,
  SelectField,
  errorText,
  formatBytes,
  formatMs,
  humanize,
  type Notify,
} from "./ui";

const binLabels: Record<BinCategory, string> = {
  broll: "B-roll",
  sfx: "SFX",
  music: "Music",
  overlay: "Overlays",
  hook: "Hooks",
  character_ref: "Character refs",
  ai_take: "AI takes",
  voiceover: "Voiceover",
  other: "Other",
};

const scopeLabels: Record<FormatScope, string> = {
  both: "Shared only (9:16 + 16:9)",
  short: "Usable in Shorts (9:16 + shared)",
  long_form: "Usable in Long-form (16:9 + shared)",
};

const kindIcons = {
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
  document: FileText,
  link: Link2,
};

function inferBinFromPath(relativePath: string): BinCategory {
  const lower = relativePath.toLowerCase();
  if (lower.includes("/broll/") || lower.startsWith("broll/")) return "broll";
  if (lower.includes("/sfx/") || lower.startsWith("sfx/")) return "sfx";
  if (lower.includes("/music/") || lower.startsWith("music/")) return "music";
  if (lower.includes("/overlay") || lower.startsWith("overlays/"))
    return "overlay";
  if (lower.includes("/hook") || lower.startsWith("hooks/")) return "hook";
  if (lower.includes("/character")) return "character_ref";
  if (lower.includes("/take")) return "ai_take";
  if (lower.includes("/audio/") || lower.includes("/voice")) return "voiceover";
  return "other";
}

function inferKind(
  mimeType: string | undefined,
  relativePath: string,
): Resource["kind"] {
  const mime = (mimeType || "").toLowerCase();
  const ext = relativePath.split(".").pop()?.toLowerCase() || "";
  if (
    mime.startsWith("video/") ||
    ["mp4", "mov", "webm", "mkv", "m4v"].includes(ext)
  )
    return "video";
  if (
    mime.startsWith("audio/") ||
    ["wav", "mp3", "m4a", "ogg", "aac", "flac"].includes(ext)
  )
    return "audio";
  if (
    mime.startsWith("image/") ||
    ["png", "jpg", "jpeg", "webp", "gif", "avif"].includes(ext)
  )
    return "image";
  return "document";
}

function categoryForBin(bin: BinCategory): Resource["category"] {
  switch (bin) {
    case "sfx":
      return "sfx";
    case "music":
      return "music";
    case "character_ref":
      return "character";
    case "voiceover":
      return "voice";
    default:
      return "other";
  }
}

function storageTiers(resource: Resource): ("local" | "cloud" | "external")[] {
  const tiers: ("local" | "cloud" | "external")[] = [];
  if (resource.localRelativePath) tiers.push("local");
  if (resource.storagePath) tiers.push("cloud");
  if (resource.url) tiers.push("external");
  return tiers;
}

type PreviewTarget =
  | { kind: "resource"; resource: Resource }
  | { kind: "local_file"; file: DaemonMediaFile };

export function EditHub({
  notify,
  onOpenEpisode,
  onOpenSettings,
}: {
  notify: Notify;
  onOpenEpisode: (episode: Episode) => void;
  onOpenSettings: () => void;
}) {
  const {
    workspace,
    updateWorkspace,
    daemon,
    listLocalMedia,
    indexLocalMedia,
    fetchLocalMediaBlobUrl,
    startProxyJob,
    getDaemonJob,
    cancelDaemonJob,
    resolveResourceUrl,
    isSaving,
  } = useStudio();

  const [query, setQuery] = useState("");
  const [binFilter, setBinFilter] = useState<string>("all");
  const [scopeFilter, setScopeFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [targetEpisodeId, setTargetEpisodeId] = useState<string>(
    () => workspace.episodes[0]?.id ?? "",
  );

  const [localFiles, setLocalFiles] = useState<DaemonMediaFile[]>([]);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localError, setLocalError] = useState("");
  const [indexingPath, setIndexingPath] = useState<string | null>(null);
  const [indexBin, setIndexBin] = useState<BinCategory>("broll");
  const [indexScope, setIndexScope] = useState<FormatScope>("both");
  const [autoInferBin, setAutoInferBin] = useState(true);
  const [proxyJob, setProxyJob] = useState<{
    job: DaemonJob;
    relativePath: string;
  } | null>(null);

  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const blobUrlRef = useRef<string | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);

  const activeTargetEpisode =
    workspace.episodes.find((ep) => ep.id === targetEpisodeId) ??
    workspace.episodes[0] ??
    null;

  const revokePreviewBlob = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      previewAbortRef.current?.abort();
      revokePreviewBlob();
    },
    [revokePreviewBlob],
  );

  const scanLocalMedia = useCallback(async () => {
    if (!daemon?.connected) return;
    setLoadingLocal(true);
    setLocalError("");
    try {
      const files = await listLocalMedia();
      setLocalFiles(files);
    } catch (cause) {
      setLocalError(errorText(cause));
    } finally {
      setLoadingLocal(false);
    }
  }, [daemon?.connected, listLocalMedia]);

  useEffect(() => {
    if (!daemon?.connected) return;
    let disposed = false;
    void listLocalMedia()
      .then((files) => {
        if (!disposed) {
          setLocalFiles(files);
          setLocalError("");
        }
      })
      .catch((cause) => {
        if (!disposed) setLocalError(errorText(cause));
      });
    return () => {
      disposed = true;
    };
  }, [daemon?.connected, listLocalMedia]);

  const visibleLocalFiles = daemon?.connected ? localFiles : [];

  const workspaceRef = useRef(workspace);
  const updateWorkspaceRef = useRef(updateWorkspace);
  const getDaemonJobRef = useRef(getDaemonJob);
  const notifyRef = useRef(notify);
  useEffect(() => {
    workspaceRef.current = workspace;
    updateWorkspaceRef.current = updateWorkspace;
    getDaemonJobRef.current = getDaemonJob;
    notifyRef.current = notify;
  }, [getDaemonJob, notify, updateWorkspace, workspace]);

  const activeProxyJobId =
    proxyJob && ["queued", "running"].includes(proxyJob.job.status)
      ? proxyJob.job.id
      : null;
  const activeProxyRelativePath = proxyJob?.relativePath ?? null;

  // Poll active FFmpeg proxy job until terminal status.
  useEffect(() => {
    if (!activeProxyJobId || !activeProxyRelativePath) return;
    let disposed = false;
    const timer = window.setInterval(() => {
      void getDaemonJobRef
        .current(activeProxyJobId)
        .then(async (nextJob) => {
          if (disposed) return;
          setProxyJob((prev) => (prev ? { ...prev, job: nextJob } : null));
          if (nextJob.status === "completed" && nextJob.outputRelativePath) {
            const latestWorkspace = workspaceRef.current;
            const target = latestWorkspace.resources.find(
              (r) => r.localRelativePath === activeProxyRelativePath,
            );
            if (target) {
              try {
                await updateWorkspaceRef.current({
                  ...latestWorkspace,
                  resources: latestWorkspace.resources.map((r) =>
                    r.id === target.id
                      ? {
                          ...r,
                          proxyRelativePath: nextJob.outputRelativePath,
                          updatedAt: new Date().toISOString(),
                        }
                      : r,
                  ),
                });
                notifyRef.current(`Proxy ready for ${target.title}.`);
              } catch (cause) {
                notifyRef.current(errorText(cause), "error");
              }
            } else {
              notifyRef.current(
                `Proxy generated at ${nextJob.outputRelativePath}.`,
              );
            }
          } else if (nextJob.status === "failed") {
            notifyRef.current(
              nextJob.error || "Proxy generation failed.",
              "error",
            );
          }
        })
        .catch((cause) => {
          if (!disposed) setLocalError(errorText(cause));
        });
    }, 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activeProxyJobId, activeProxyRelativePath]);

  const binCounts = useMemo(() => {
    const counts = new Map<BinCategory, number>();
    for (const bin of binCategories) counts.set(bin, 0);
    for (const resource of workspace.resources) {
      const bin = getResourceBinCategory(resource);
      counts.set(bin, (counts.get(bin) ?? 0) + 1);
    }
    return counts;
  }, [workspace.resources]);

  const filteredResources = useMemo(
    () =>
      workspace.resources.filter((resource) => {
        const bin = getResourceBinCategory(resource);
        const scope = getResourceFormatScope(resource);
        const tiers = storageTiers(resource);
        if (binFilter !== "all" && bin !== binFilter) return false;
        if (
          scopeFilter !== "all" &&
          !(scopeFilter === "both"
            ? scope === "both"
            : scope === scopeFilter || scope === "both")
        )
          return false;
        if (tierFilter !== "all" && !tiers.includes(tierFilter as "local" | "cloud" | "external"))
          return false;
        if (!query.trim()) return true;
        const haystack = [
          resource.title,
          resource.notes,
          resource.filename ?? "",
          resource.localRelativePath ?? "",
          resource.resolution ?? "",
          binLabels[bin],
          ...resource.tags,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query.trim().toLowerCase());
      }),
    [binFilter, query, scopeFilter, tierFilter, workspace.resources],
  );

  const handleIndexFile = async (file: DaemonMediaFile) => {
    setIndexingPath(file.relativePath);
    setLocalError("");
    try {
      const info = await indexLocalMedia(file.relativePath);
      const bin = autoInferBin ? inferBinFromPath(file.relativePath) : indexBin;
      const filename =
        file.relativePath.split("/").pop()?.slice(0, 255) || "local-media";
      const now = new Date().toISOString();
      const candidate: Resource = {
        id: crypto.randomUUID(),
        title: filename.replace(/\.[^/.]+$/, "").slice(0, 200) || filename,
        kind: inferKind(info.mimeType, file.relativePath),
        category: categoryForBin(bin),
        binCategory: bin,
        formatScope: indexScope,
        url: "",
        filename,
        mimeType: info.mimeType?.slice(0, 150),
        size: info.size,
        notes:
          info.size > 104857600
            ? `Local master (${formatBytes(info.size)}) indexed via Local Companion Daemon.`
            : "",
        tags: [bin],
        durationMs:
          typeof info.durationMs === "number" &&
          info.durationMs >= 0 &&
          info.durationMs <= videoFormatSettings.long_form.maxDuration * 1000
            ? Math.round(info.durationMs)
            : undefined,
        resolution: info.resolution?.slice(0, 40),
        fps:
          typeof info.fps === "number" && info.fps > 0 && info.fps <= 240
            ? info.fps
            : undefined,
        checksumSha256: /^[0-9a-f]{64}$/i.test(info.checksumSha256)
          ? info.checksumSha256.toLowerCase()
          : undefined,
        localRelativePath: info.relativePath,
        syncPolicy: info.size > 104857600 ? "local_only" : "sync_proxy",
        createdAt: now,
        updatedAt: now,
      };
      const parsed = resourceSchema.safeParse(candidate);
      if (!parsed.success) {
        throw new Error(
          parsed.error.issues.map((issue) => issue.message).join(" "),
        );
      }
      const latestWorkspace = workspaceRef.current;
      await updateWorkspace({
        ...latestWorkspace,
        resources: [parsed.data, ...latestWorkspace.resources],
      });
      notify(`Indexed “${parsed.data.title}” into ${binLabels[bin]}.`);
    } catch (cause) {
      setLocalError(errorText(cause));
      notify(errorText(cause), "error");
    } finally {
      setIndexingPath(null);
    }
  };

  const handleStartProxy = async (relativePath: string) => {
    setLocalError("");
    try {
      const episodeCtx = activeTargetEpisode?.id || "shared";
      const job = await startProxyJob(relativePath, episodeCtx);
      setProxyJob({ job, relativePath });
      notify("FFmpeg proxy job started.");
    } catch (cause) {
      setLocalError(errorText(cause));
      notify(errorText(cause), "error");
    }
  };

  const attachResourceToEpisode = async (
    resource: Resource,
    alsoAddRoughCutClip: boolean,
  ) => {
    if (!activeTargetEpisode) {
      notify("Create an episode in Ideas & episodes first.", "error");
      return;
    }
    const alreadyLinked = activeTargetEpisode.resourceIds.includes(resource.id);
    const nextResourceIds = alreadyLinked
      ? activeTargetEpisode.resourceIds
      : [...activeTargetEpisode.resourceIds, resource.id];

    let nextRoughCut = activeTargetEpisode.roughCut;
    if (alsoAddRoughCutClip) {
      const existingClips = activeTargetEpisode.roughCut?.clips ?? [];
      const existingCaptions = activeTargetEpisode.roughCut?.captions ?? [];
      const bin = getResourceBinCategory(resource);
      const track: RoughCutClip["track"] =
        resource.kind === "audio" || bin === "sfx" || bin === "music" || bin === "voiceover"
          ? "audio"
          : bin === "overlay"
            ? "overlay"
            : "video";
      const trackClips = existingClips.filter((clip) => clip.track === track);
      const timelineStartMs = trackClips.reduce(
        (maxEnd, clip) =>
          Math.max(maxEnd, clip.timelineStartMs + (clip.outMs - clip.inMs)),
        0,
      );
      const durationMs =
        resource.durationMs && resource.durationMs > 0
          ? Math.min(resource.durationMs, 43200000)
          : 3000;
      const newClip: RoughCutClip = {
        id: crypto.randomUUID(),
        label: resource.title.slice(0, 120),
        track,
        resourceId: resource.id,
        ...(resource.localRelativePath
          ? { localRelativePath: resource.localRelativePath }
          : {}),
        inMs: 0,
        outMs: Math.max(1, durationMs),
        timelineStartMs,
        volume: 1,
      };
      nextRoughCut = {
        clips: [...existingClips, newClip],
        captions: existingCaptions,
        updatedAt: new Date().toISOString(),
      };
    }

    try {
      await updateWorkspace({
        ...workspace,
        episodes: workspace.episodes.map((ep) =>
          ep.id === activeTargetEpisode.id
            ? {
                ...ep,
                resourceIds: nextResourceIds,
                ...(nextRoughCut ? { roughCut: nextRoughCut } : {}),
                updatedAt: new Date().toISOString(),
              }
            : ep,
        ),
      });
      notify(
        alsoAddRoughCutClip
          ? `Attached “${resource.title}” and added clip to “${activeTargetEpisode.title}”.`
          : `Attached “${resource.title}” to “${activeTargetEpisode.title}”.`,
      );
    } catch (cause) {
      notify(errorText(cause), "error");
    }
  };

  const openPreview = async (target: PreviewTarget) => {
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    revokePreviewBlob();
    setPreviewTarget(target);
    setPreviewUrl("");
    setPreviewError("");
    setPreviewLoading(true);
    try {
      const url =
        target.kind === "resource"
          ? await resolveResourceUrl(target.resource)
          : await fetchLocalMediaBlobUrl(
              target.file.relativePath,
              controller.signal,
            );
      if (controller.signal.aborted) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        return;
      }
      if (url.startsWith("blob:")) {
        blobUrlRef.current = url;
      }
      setPreviewUrl(url);
    } catch (cause) {
      if (!controller.signal.aborted) setPreviewError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    previewAbortRef.current?.abort();
    previewAbortRef.current = null;
    revokePreviewBlob();
    setPreviewTarget(null);
    setPreviewUrl("");
    setPreviewError("");
  };

  return (
    <div className="edit-hub">
      <div className="page-heading">
        <div>
          <span className="eyebrow">CROSS-FORMAT MEDIA BINS</span>
          <h1>
            Centralized <em>Edit Hub.</em>
          </h1>
          <p>
            Browse B-roll, SFX, music beds, overlays, hooks, character refs, and
            AI takes across 9:16 Shorts and 16:9 long-form episodes.
          </p>
        </div>
        <div className="edit-hub-target">
          <SelectField
            label="Quick-attach target episode"
            value={activeTargetEpisode?.id ?? ""}
            onChange={setTargetEpisodeId}
            disabled={!workspace.episodes.length}
          >
            {workspace.episodes.length ? (
              workspace.episodes.map((ep) => (
                <option key={ep.id} value={ep.id}>
                  {ep.title} ({videoFormatSettings[ep.format].aspectRatio})
                </option>
              ))
            ) : (
              <option value="">No episodes yet</option>
            )}
          </SelectField>
        </div>
      </div>

      <div className="bin-chip-strip" role="group" aria-label="Filter by edit bin">
        <button
          type="button"
          className={`bin-chip ${binFilter === "all" ? "active" : ""}`}
          aria-pressed={binFilter === "all"}
          onClick={() => setBinFilter("all")}
        >
          <span>All bins</span>
          <strong>{workspace.resources.length}</strong>
        </button>
        {binCategories.map((bin) => (
          <button
            key={bin}
            type="button"
            className={`bin-chip ${binFilter === bin ? "active" : ""}`}
            aria-pressed={binFilter === bin}
            onClick={() => setBinFilter(bin)}
          >
            <span>{binLabels[bin]}</span>
            <strong>{binCounts.get(bin) ?? 0}</strong>
          </button>
        ))}
      </div>

      <div className="filter-bar">
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Search edit hub assets"
            placeholder="Search B-roll, SFX, tags, resolution, or local path…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <SelectField label="Bin category" value={binFilter} onChange={setBinFilter}>
          <option value="all">All bins</option>
          {binCategories.map((bin) => (
            <option key={bin} value={bin}>
              {binLabels[bin]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Format scope" value={scopeFilter} onChange={setScopeFilter}>
          <option value="all">All formats</option>
          {formatScopes.map((scope) => (
            <option key={scope} value={scope}>
              {scopeLabels[scope]}
            </option>
          ))}
        </SelectField>
        <SelectField label="Storage tier" value={tierFilter} onChange={setTierFilter}>
          <option value="all">All storage tiers</option>
          <option value="local">Local daemon disk</option>
          <option value="cloud">Supabase Storage (&lt;= 100 MB)</option>
          <option value="external">External HTTPS link</option>
        </SelectField>
        <span className="result-count">
          {filteredResources.length} asset
          {filteredResources.length === 1 ? "" : "s"}
        </span>
      </div>

      <section className="daemon-media-panel">
        <SectionHeading
          eyebrow="LOCAL COMPANION DAEMON"
          title="Workstation disk & proxy pipeline"
          description={
            daemon?.connected
              ? `Connected to ${daemon.rootDir || daemon.url} · FFmpeg ${daemon.ffmpegAvailable ? "ready" : "missing"} · FFprobe ${daemon.ffprobeAvailable ? "ready" : "missing"}`
              : "Local disk files (>100 MB masters, raw Veo/Dreamina takes, and FFmpeg proxies) require your loopback daemon."
          }
          action={
            daemon?.connected ? (
              <Button
                variant="secondary"
                size="sm"
                isDisabled={loadingLocal}
                onPress={() => {
                  void scanLocalMedia();
                }}
              >
                <RefreshCw size={14} />
                {loadingLocal ? "Scanning…" : "Rescan local disk"}
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onPress={onOpenSettings}>
                <Server size={14} /> Pair daemon in Settings
              </Button>
            )
          }
        />

        {!daemon?.connected ? (
          <div className="info-callout">
            <HardDrive size={19} />
            <div>
              <p>
                Local Companion Daemon is offline. To browse files in your
                local <code>VidelityWorkspace</code> folder, compute SHA-256 +
                FFprobe metadata, or build edit proxies, start the daemon on{" "}
                <code>127.0.0.1</code> and paste its one-time pairing token in{" "}
                <strong>Channel &amp; settings</strong>. Cloud and external assets
                below remain available.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="daemon-index-controls">
              <label className="sf-checkbox">
                <input
                  type="checkbox"
                  checked={autoInferBin}
                  onChange={(event) => setAutoInferBin(event.target.checked)}
                />
                <span>Infer bin category from folder path</span>
              </label>
              {!autoInferBin && (
                <SelectField
                  label="Index into bin"
                  value={indexBin}
                  onChange={(value) => setIndexBin(value as BinCategory)}
                >
                  {binCategories.map((bin) => (
                    <option key={bin} value={bin}>
                      {binLabels[bin]}
                    </option>
                  ))}
                </SelectField>
              )}
              <SelectField
                label="Default format scope"
                value={indexScope}
                onChange={(value) => setIndexScope(value as FormatScope)}
              >
                {formatScopes.map((scope) => (
                  <option key={scope} value={scope}>
                    {scopeLabels[scope]}
                  </option>
                ))}
              </SelectField>
            </div>

            {localError && <ErrorMessage error={localError} />}

            {proxyJob && (
              <div className="daemon-job-banner" role="status">
                <div className="daemon-job-head">
                  <strong>
                    Proxy job · {proxyJob.relativePath} ({humanize(proxyJob.job.status)})
                  </strong>
                  <span>{proxyJob.job.progress}%</span>
                </div>
                <div className="progress-track">
                  <span style={{ width: `${proxyJob.job.progress}%` }} />
                </div>
                <div className="daemon-job-foot">
                  <span>{proxyJob.job.message}</span>
                  {["queued", "running"].includes(proxyJob.job.status) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        void cancelDaemonJob(proxyJob.job.id).catch((cause) =>
                          setLocalError(errorText(cause)),
                        );
                      }}
                    >
                      <Square size={13} /> Cancel job
                    </Button>
                  )}
                </div>
              </div>
            )}

            {loadingLocal ? (
              <p className="field-hint">
                <LoaderCircle size={14} className="spin" /> Scanning local workspace
                media…
              </p>
            ) : visibleLocalFiles.length ? (
              <div className="daemon-file-list">
                {visibleLocalFiles.map((file) => {
                  const indexed = workspace.resources.find(
                    (resource) => resource.localRelativePath === file.relativePath,
                  );
                  const inferredKind = inferKind(undefined, file.relativePath);
                  return (
                    <div className="daemon-file-row" key={file.relativePath}>
                      <div className="daemon-file-meta">
                        <strong>{file.relativePath}</strong>
                        <span>
                          {formatBytes(file.size)} · Modified{" "}
                          {new Date(file.modifiedAt).toLocaleDateString("en-US")}
                          {indexed ? ` · Indexed as “${indexed.title}”` : ""}
                          {indexed?.proxyRelativePath
                            ? ` · Proxy: ${indexed.proxyRelativePath}`
                            : ""}
                        </span>
                      </div>
                      <div className="button-row">
                        <Button
                          variant="ghost"
                          size="sm"
                          onPress={() => {
                            void openPreview({ kind: "local_file", file });
                          }}
                        >
                          <Play size={14} /> Preview
                        </Button>
                        {inferredKind === "video" && daemon.ffmpegAvailable && (
                          <Button
                            variant="ghost"
                            size="sm"
                            isDisabled={Boolean(
                              proxyJob &&
                                ["queued", "running"].includes(proxyJob.job.status),
                            )}
                            onPress={() => {
                              void handleStartProxy(file.relativePath);
                            }}
                          >
                            <FolderSync size={14} /> Build proxy
                          </Button>
                        )}
                        {indexed ? (
                          <span className="tier-pill tier-local">
                            <Check size={13} /> Indexed
                          </span>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            isDisabled={isSaving || indexingPath !== null}
                            onPress={() => {
                              void handleIndexFile(file);
                            }}
                          >
                            <Plus size={14} />
                            {indexingPath === file.relativePath
                              ? "Indexing…"
                              : "Index to Edit Hub"}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="inline-empty">
                No media files discovered yet in your local workspace root. Add
                files under <code>shared-bins/</code> or{" "}
                <code>episodes/&lt;id&gt;/takes/</code> and rescan.
              </p>
            )}
          </>
        )}
      </section>

      {filteredResources.length ? (
        <div className="edit-hub-grid">
          {filteredResources.map((resource) => {
            const Icon = kindIcons[resource.kind];
            const bin = getResourceBinCategory(resource);
            const scope = getResourceFormatScope(resource);
            const tiers = storageTiers(resource);
            const isAttached = Boolean(
              activeTargetEpisode?.resourceIds.includes(resource.id),
            );
            const canPreview = Boolean(
              resource.storagePath || resource.localRelativePath || resource.url,
            );
            return (
              <article className="edit-hub-card" key={resource.id}>
                <div className="edit-hub-card-top">
                  <span className="toolkit-icon purple">
                    <Icon size={18} />
                  </span>
                  <div className="edit-hub-card-badges">
                    <span className="tier-pill">{binLabels[bin]}</span>
                    <span className="tier-pill">
                      {scope === "both"
                        ? "9:16 + 16:9"
                        : scope === "short"
                          ? "9:16 Short"
                          : "16:9 Long-form"}
                    </span>
                    {tiers.map((tier) => (
                      <span className={`tier-pill tier-${tier}`} key={tier}>
                        {tier === "local"
                          ? "Local disk"
                          : tier === "cloud"
                            ? "Cloud"
                            : "HTTPS link"}
                      </span>
                    ))}
                  </div>
                </div>

                <h3>{resource.title}</h3>
                <p className="edit-hub-card-notes">
                  {resource.localRelativePath ||
                    resource.notes ||
                    resource.filename ||
                    resource.url ||
                    "Saved metadata"}
                </p>

                <dl className="edit-hub-specs">
                  {typeof resource.durationMs === "number" && (
                    <div>
                      <dt>Duration</dt>
                      <dd>{formatMs(resource.durationMs)}</dd>
                    </div>
                  )}
                  {resource.resolution && (
                    <div>
                      <dt>Resolution</dt>
                      <dd>{resource.resolution}</dd>
                    </div>
                  )}
                  {resource.fps && (
                    <div>
                      <dt>FPS</dt>
                      <dd>{resource.fps}</dd>
                    </div>
                  )}
                  {resource.proxyRelativePath && (
                    <div>
                      <dt>Proxy</dt>
                      <dd>Ready</dd>
                    </div>
                  )}
                </dl>

                {resource.tags.length > 0 && (
                  <div className="tag-list">
                    {resource.tags.slice(0, 5).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                )}

                <div className="edit-hub-card-actions">
                  {canPreview && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => {
                        void openPreview({ kind: "resource", resource });
                      }}
                    >
                      <Play size={14} /> Preview
                    </Button>
                  )}
                  {resource.localRelativePath &&
                    resource.kind === "video" &&
                    daemon?.connected &&
                    daemon.ffmpegAvailable && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => {
                          void handleStartProxy(resource.localRelativePath!);
                        }}
                      >
                        <FolderSync size={14} /> Proxy
                      </Button>
                    )}
                  {activeTargetEpisode && (
                    <>
                      <Button
                        variant={isAttached ? "ghost" : "secondary"}
                        size="sm"
                        isDisabled={isSaving}
                        onPress={() => {
                          void attachResourceToEpisode(resource, false);
                        }}
                      >
                        {isAttached ? (
                          <>
                            <Check size={14} /> Attached
                          </>
                        ) : (
                          <>
                            <Layers size={14} /> Attach to episode
                          </>
                        )}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        isDisabled={isSaving}
                        onPress={() => {
                          void attachResourceToEpisode(resource, true);
                        }}
                      >
                        <Scissors size={14} /> Add to rough cut
                      </Button>
                    </>
                  )}
                  {activeTargetEpisode && isAttached && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => onOpenEpisode(activeTargetEpisode)}
                    >
                      Open episode <ArrowRight size={14} />
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No Edit Hub assets match these filters"
          description="Index local daemon media above, upload assets in the Resource library, or loosen your bin, format, or storage filters."
        />
      )}

      {previewTarget && (
        <Dialog
          title={
            previewTarget.kind === "resource"
              ? previewTarget.resource.title
              : previewTarget.file.relativePath
          }
          description={
            previewTarget.kind === "resource"
              ? `${binLabels[getResourceBinCategory(previewTarget.resource)]} · ${scopeLabels[getResourceFormatScope(previewTarget.resource)]}`
              : `Local Companion Daemon stream · ${formatBytes(previewTarget.file.size)}`
          }
          onClose={closePreview}
          wide
        >
          {previewLoading && (
            <div className="preview-placeholder">
              <LoaderCircle className="spin" size={24} />
              <p>Loading media preview…</p>
            </div>
          )}
          {previewError && <ErrorMessage error={previewError} />}
          {previewUrl &&
            (() => {
              const mediaKind =
                previewTarget.kind === "resource"
                  ? previewTarget.resource.kind
                  : inferKind(undefined, previewTarget.file.relativePath);
              if (mediaKind === "image") {
                return (
                  <Image
                    className="resource-media"
                    src={previewUrl}
                    alt={
                      previewTarget.kind === "resource"
                        ? previewTarget.resource.title
                        : previewTarget.file.relativePath
                    }
                    width={1200}
                    height={800}
                    unoptimized
                    style={{ height: "auto" }}
                  />
                );
              }
              if (mediaKind === "video") {
                return (
                  <video
                    className="resource-media"
                    src={previewUrl}
                    controls
                    preload="metadata"
                  />
                );
              }
              if (mediaKind === "audio") {
                return (
                  <audio
                    className="resource-audio"
                    src={previewUrl}
                    controls
                    preload="metadata"
                  />
                );
              }
              return (
                <p className="field-hint">
                  Preview link resolved: <code>{previewUrl}</code>
                </p>
              );
            })()}
          <div className="dialog-actions">
            <Button variant="secondary" onPress={closePreview}>
              Close
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
