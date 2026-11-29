"use client";

import {
  CheckCircle2,
  Download,
  Film,
  FolderOutput,
  HardDrive,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CapCutExportResult,
  DaemonJob,
} from "@/lib/client/daemon-client";
import { useStudio } from "@/lib/client/studio-provider";
import {
  buildCapCutManifest,
  buildSrtSubtitles,
  buildTimelineEdl,
  type Episode,
  type RoughCut,
  type RoughCutCaption,
  type RoughCutClip,
  type Workspace,
} from "@/lib/domain";
import {
  Button,
  ErrorMessage,
  Field,
  SectionHeading,
  SelectField,
  downloadJson,
  downloadText,
  errorText,
  formatMs,
  humanize,
  type Notify,
} from "./ui";

const tracks: RoughCutClip["track"][] = ["video", "overlay", "audio"];

const trackColors: Record<RoughCutClip["track"], string> = {
  video: "#f1815d",
  overlay: "#af9ae4",
  audio: "#86bbaa",
};

function safeSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "episode"
  );
}

export function RoughCutEditor({
  episode,
  workspace,
  onChange,
  notify,
}: {
  episode: Episode;
  workspace: Workspace;
  onChange: (roughCut: RoughCut) => void;
  notify: Notify;
}) {
  const studio = useStudio();
  const daemon = studio.daemon;
  const exportCapCutToDaemon = studio.exportCapCutToDaemon;
  const startRoughCutJob = studio.startRoughCutJob;
  const getDaemonJob = studio.getDaemonJob;
  const cancelDaemonJob = studio.cancelDaemonJob;
  const fetchLocalMediaBlobUrl = studio.fetchLocalMediaBlobUrl;

  const roughCut: RoughCut = episode.roughCut ?? { clips: [], captions: [] };
  const [exporting, setExporting] = useState(false);
  const [exportResult, setExportResult] = useState<CapCutExportResult | null>(
    null,
  );
  const [exportError, setExportError] = useState("");

  const [outputName, setOutputName] = useState(
    `${safeSlug(episode.title)}-rough-cut.mp4`,
  );
  const [renderJob, setRenderJob] = useState<DaemonJob | null>(null);
  const [renderError, setRenderError] = useState("");
  const [previewBlobUrl, setPreviewBlobUrl] = useState("");
  const [loadingPreview, setLoadingPreview] = useState(false);
  const blobUrlRef = useRef<string | null>(null);
  const previewAbortRef = useRef<AbortController | null>(null);
  const getDaemonJobRef = useRef(getDaemonJob);
  const notifyRef = useRef(notify);
  useEffect(() => {
    getDaemonJobRef.current = getDaemonJob;
    notifyRef.current = notify;
  }, [getDaemonJob, notify]);

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, []);

  const activeRenderJobId =
    renderJob && ["queued", "running"].includes(renderJob.status)
      ? renderJob.id
      : null;

  useEffect(() => {
    if (!activeRenderJobId || !getDaemonJobRef.current) return;
    let disposed = false;
    const timer = window.setInterval(() => {
      const fetchJob = getDaemonJobRef.current;
      if (!fetchJob) return;
      void fetchJob(activeRenderJobId)
        .then((next) => {
          if (disposed) return;
          setRenderJob(next);
          if (next.status === "completed") {
            notifyRef.current("Rough-cut MP4 preview rendered.");
          } else if (next.status === "failed") {
            setRenderError(next.error || "Rough-cut render failed.");
          }
        })
        .catch((cause) => {
          if (!disposed) setRenderError(errorText(cause));
        });
    }, 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activeRenderJobId]);

  const update = (patch: Partial<RoughCut>) =>
    onChange({
      ...roughCut,
      ...patch,
      updatedAt: new Date().toISOString(),
    });

  const maxTimelineMs = useMemo(() => {
    const episodeMs = Math.max(1000, episode.durationSeconds * 1000);
    return roughCut.clips.reduce(
      (max, clip) =>
        Math.max(max, clip.timelineStartMs + Math.max(0, clip.outMs - clip.inMs)),
      episodeMs,
    );
  }, [episode.durationSeconds, roughCut.clips]);

  const addClip = () => {
    const videoClips = roughCut.clips.filter((c) => c.track === "video");
    const nextStart = videoClips.reduce(
      (max, clip) =>
        Math.max(max, clip.timelineStartMs + Math.max(0, clip.outMs - clip.inMs)),
      0,
    );
    const clip: RoughCutClip = {
      id: crypto.randomUUID(),
      label: `Clip ${roughCut.clips.length + 1}`,
      track: "video",
      inMs: 0,
      outMs: 3000,
      timelineStartMs: nextStart,
      volume: 1,
    };
    update({ clips: [...roughCut.clips, clip] });
  };

  const updateClip = (id: string, patch: Partial<RoughCutClip>) =>
    update({
      clips: roughCut.clips.map((clip) =>
        clip.id === id ? { ...clip, ...patch } : clip,
      ),
    });

  const removeClip = (clip: RoughCutClip) => {
    const hasContent = Boolean(
      clip.resourceId ||
        clip.localRelativePath ||
        clip.beatId ||
        clip.takeVersion?.trim(),
    );
    if (
      hasContent &&
      !window.confirm(`Remove rough-cut clip “${clip.label}”?`)
    )
      return;
    update({
      clips: roughCut.clips.filter((item) => item.id !== clip.id),
    });
  };

  const addCaption = () => {
    const lastEnd = roughCut.captions.reduce(
      (max, cue) => Math.max(max, cue.endMs),
      0,
    );
    const cue: RoughCutCaption = {
      id: crypto.randomUUID(),
      startMs: lastEnd,
      endMs: lastEnd + 2000,
      text: "",
    };
    update({ captions: [...roughCut.captions, cue] });
  };

  const seedCaptionsFromStoryboard = () => {
    const dialogueBeats = [...episode.beats]
      .filter((beat) => beat.dialogue.trim().length > 0)
      .sort((a, b) => a.start - b.start);
    if (!dialogueBeats.length) {
      notify("Add dialogue to storyboard beats first.", "error");
      return;
    }
    if (
      roughCut.captions.length > 0 &&
      !window.confirm(
        "Replace existing caption cues with dialogue from storyboard beats?",
      )
    )
      return;
    const seeded: RoughCutCaption[] = dialogueBeats.map((beat) => {
      const startMs = Math.max(0, Math.round(beat.start * 1000));
      const endMs = Math.max(startMs + 1, Math.round(beat.end * 1000));
      return {
        id: crypto.randomUUID(),
        startMs,
        endMs,
        text: beat.dialogue.trim(),
      };
    });
    update({ captions: seeded });
    notify(`Seeded ${seeded.length} caption cues from storyboard dialogue.`);
  };

  const updateCaption = (id: string, patch: Partial<RoughCutCaption>) =>
    update({
      captions: roughCut.captions.map((cue) =>
        cue.id === id ? { ...cue, ...patch } : cue,
      ),
    });

  const removeCaption = (cue: RoughCutCaption) => {
    if (
      cue.text.trim() &&
      !window.confirm(`Remove caption cue “${cue.text.slice(0, 40)}”?`)
    )
      return;
    update({
      captions: roughCut.captions.filter((item) => item.id !== cue.id),
    });
  };

  const localRenderClips = useMemo(() => {
    return [...roughCut.clips]
      .sort((a, b) => a.timelineStartMs - b.timelineStartMs)
      .map((clip) => {
        const linkedResource = clip.resourceId
          ? workspace.resources.find((r) => r.id === clip.resourceId)
          : undefined;
        const relativePath =
          clip.localRelativePath || linkedResource?.localRelativePath;
        return relativePath && clip.outMs > clip.inMs
          ? {
              clip,
              relativePath,
              inMs: clip.inMs,
              outMs: clip.outMs,
            }
          : null;
      })
      .filter(
        (
          entry,
        ): entry is {
          clip: RoughCutClip;
          relativePath: string;
          inMs: number;
          outMs: number;
        } => entry !== null,
      );
  }, [roughCut.clips, workspace.resources]);

  const handleDaemonCapCutExport = async () => {
    if (!exportCapCutToDaemon) return;
    setExporting(true);
    setExportError("");
    try {
      const result = await exportCapCutToDaemon(episode);
      setExportResult(result);
      notify(`CapCut package exported to ${result.exportRelativePath}.`);
    } catch (cause) {
      setExportError(errorText(cause));
      notify(errorText(cause), "error");
    } finally {
      setExporting(false);
    }
  };

  const handleStartRender = async () => {
    if (!startRoughCutJob) return;
    if (!localRenderClips.length) {
      setRenderError(
        "Link at least one clip with a localRelativePath (or local resource) before rendering.",
      );
      return;
    }
    setRenderError("");
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
      setPreviewBlobUrl("");
    }
    try {
      const job = await startRoughCutJob(
        episode.id,
        localRenderClips.map(({ clip, relativePath, inMs, outMs }) => ({
          relativePath,
          track: clip.track,
          inMs,
          outMs,
          volume: clip.volume,
        })),
        outputName.trim() || `${safeSlug(episode.title)}-rough-cut.mp4`,
      );
      setRenderJob(job);
      notify("Rough-cut FFmpeg render started.");
    } catch (cause) {
      setRenderError(errorText(cause));
      notify(errorText(cause), "error");
    }
  };

  const handlePreviewRender = async () => {
    if (!renderJob?.outputRelativePath || !fetchLocalMediaBlobUrl) return;
    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    setLoadingPreview(true);
    setRenderError("");
    try {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      const url = await fetchLocalMediaBlobUrl(
        renderJob.outputRelativePath,
        controller.signal,
      );
      if (controller.signal.aborted) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
        return;
      }
      blobUrlRef.current = url;
      setPreviewBlobUrl(url);
    } catch (cause) {
      if (!controller.signal.aborted) setRenderError(errorText(cause));
    } finally {
      if (!controller.signal.aborted) setLoadingPreview(false);
    }
  };

  const slug = safeSlug(episode.title);

  return (
    <div className="rough-cut">
      <SectionHeading
        title="Rough-cut timeline & CapCut handoff"
        description="Map takes, B-roll, overlays, audio stems, and captions non-destructively onto your storyboard without touching your script."
        action={
          <Button
            variant="secondary"
            size="sm"
            isDisabled={roughCut.clips.length >= 500}
            onPress={addClip}
          >
            <Plus size={15} /> Add clip
          </Button>
        }
      />

      <div
        className="rough-cut-lanes"
        role="region"
        aria-label="Rough-cut track timeline"
      >
        {tracks.map((track) => {
          const trackClips = roughCut.clips.filter(
            (clip) => clip.track === track,
          );
          return (
            <div className="rough-cut-lane" key={track}>
              <span className="rough-cut-lane-label">{humanize(track)}</span>
              <div className="rough-cut-lane-track">
                {trackClips.map((clip) => {
                  const leftPct = Math.min(
                    100,
                    Math.max(0, (clip.timelineStartMs / maxTimelineMs) * 100),
                  );
                  const durMs = Math.max(100, clip.outMs - clip.inMs);
                  const widthPct = Math.max(
                    3,
                    Math.min(100 - leftPct, (durMs / maxTimelineMs) * 100),
                  );
                  return (
                    <div
                      key={clip.id}
                      className="rough-cut-lane-clip"
                      title={`${clip.label}: ${formatMs(clip.timelineStartMs)} (${formatMs(durMs)})`}
                      style={{
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        background: trackColors[track],
                      }}
                    >
                      <span>{clip.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {!roughCut.clips.length ? (
        <p className="inline-empty">
          No rough-cut clips yet. Add clips here or push assets directly from the
          Edit Hub.
        </p>
      ) : (
        <div className="rough-cut-clip-list">
          {roughCut.clips.map((clip, index) => {
            const invalidRange = clip.outMs <= clip.inMs;
            return (
              <div className="rough-cut-clip-card" key={clip.id}>
                <div className="subsection-heading">
                  <span className="eyebrow">
                    CLIP {String(index + 1).padStart(2, "0")} ·{" "}
                    {humanize(clip.track)}
                    {clip.takeVersion ? ` · ${clip.takeVersion}` : ""}
                  </span>
                  <Button
                    isIconOnly
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove clip ${index + 1}`}
                    onPress={() => removeClip(clip)}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>

                <div className="form-grid">
                  <Field
                    label={`Clip ${index + 1} label`}
                    value={clip.label}
                    maxLength={120}
                    onChange={(label) => updateClip(clip.id, { label })}
                  />
                  <SelectField
                    label={`Clip ${index + 1} track`}
                    value={clip.track}
                    onChange={(value) =>
                      updateClip(clip.id, {
                        track: value as RoughCutClip["track"],
                      })
                    }
                  >
                    {tracks.map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label={`Clip ${index + 1} storyboard beat`}
                    value={clip.beatId ?? ""}
                    onChange={(value) =>
                      updateClip(clip.id, { beatId: value || undefined })
                    }
                  >
                    <option value="">Unlinked</option>
                    {episode.beats.map((beat, beatIndex) => (
                      <option key={beat.id} value={beat.id}>
                        {beatIndex + 1}. {beat.label} ({beat.start}–{beat.end}s)
                      </option>
                    ))}
                  </SelectField>
                  <SelectField
                    label={`Clip ${index + 1} workspace resource`}
                    value={clip.resourceId ?? ""}
                    onChange={(value) => {
                      const chosen = workspace.resources.find(
                        (r) => r.id === value,
                      );
                      updateClip(clip.id, {
                        resourceId: value || undefined,
                        ...(chosen?.localRelativePath && !clip.localRelativePath
                          ? { localRelativePath: chosen.localRelativePath }
                          : {}),
                        ...(chosen &&
                        (clip.label.startsWith("Clip ") || !clip.label.trim())
                          ? { label: chosen.title.slice(0, 120) }
                          : {}),
                      });
                    }}
                  >
                    <option value="">None (use local path)</option>
                    {workspace.resources.map((resource) => (
                      <option key={resource.id} value={resource.id}>
                        {resource.title} ({humanize(resource.kind)})
                      </option>
                    ))}
                  </SelectField>
                </div>

                <div className="form-grid">
                  <Field
                    label={`Clip ${index + 1} local relative path`}
                    value={clip.localRelativePath ?? ""}
                    placeholder="episodes/<id>/takes/shot-1.mp4"
                    onChange={(value) =>
                      updateClip(clip.id, {
                        localRelativePath: value.trim() ? value : undefined,
                      })
                    }
                  />
                  <Field
                    label={`Clip ${index + 1} take version`}
                    value={clip.takeVersion ?? ""}
                    placeholder="Veo Take 2, Dreamina v1…"
                    maxLength={100}
                    onChange={(value) =>
                      updateClip(clip.id, {
                        takeVersion: value.trim() ? value : undefined,
                      })
                    }
                  />
                </div>

                <div className="rough-cut-timing-grid">
                  <Field
                    label="In (ms)"
                    type="number"
                    min={0}
                    max={43200000}
                    step={50}
                    value={clip.inMs}
                    hint={formatMs(clip.inMs)}
                    onChange={(value) => {
                      const num = Number(value);
                      updateClip(clip.id, {
                        inMs: Number.isFinite(num)
                          ? Math.max(0, Math.round(num))
                          : 0,
                      });
                    }}
                  />
                  <Field
                    label="Out (ms)"
                    type="number"
                    min={1}
                    max={43200000}
                    step={50}
                    value={clip.outMs}
                    hint={formatMs(clip.outMs)}
                    aria-invalid={invalidRange}
                    onChange={(value) => {
                      const num = Number(value);
                      updateClip(clip.id, {
                        outMs: Number.isFinite(num)
                          ? Math.max(0, Math.round(num))
                          : 0,
                      });
                    }}
                  />
                  <Field
                    label="Timeline start (ms)"
                    type="number"
                    min={0}
                    max={43200000}
                    step={50}
                    value={clip.timelineStartMs}
                    hint={formatMs(clip.timelineStartMs)}
                    onChange={(value) => {
                      const num = Number(value);
                      updateClip(clip.id, {
                        timelineStartMs: Number.isFinite(num)
                          ? Math.max(0, Math.round(num))
                          : 0,
                      });
                    }}
                  />
                  <Field
                    label="Volume (0–2)"
                    type="number"
                    min={0}
                    max={2}
                    step={0.05}
                    value={clip.volume}
                    hint={`${Math.round(clip.volume * 100)}%`}
                    onChange={(value) => {
                      const num = Number(value);
                      updateClip(clip.id, {
                        volume: Number.isFinite(num)
                          ? Math.min(2, Math.max(0, num))
                          : 1,
                      });
                    }}
                  />
                </div>
                {invalidRange && (
                  <ErrorMessage error="Clip out time must be greater than in time." />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="form-section">
        <SectionHeading
          eyebrow="TIMED SUBTITLES"
          title="Captions & SRT cues"
          description="Edit timed English caption cues or seed them straight from your storyboard dialogue."
          action={
            <div className="button-row">
              <Button
                variant="secondary"
                size="sm"
                onPress={seedCaptionsFromStoryboard}
              >
                <Sparkles size={14} /> Seed captions from storyboard dialogue
              </Button>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={roughCut.captions.length >= 1000}
                onPress={addCaption}
              >
                <Plus size={14} /> Add caption
              </Button>
            </div>
          }
        />

        {!roughCut.captions.length ? (
          <p className="inline-empty">
            No caption cues yet. Click “Seed captions from storyboard dialogue”
            or add cues manually.
          </p>
        ) : (
          <div className="rough-cut-captions">
            {roughCut.captions.map((cue, index) => {
              const invalidCue = cue.endMs <= cue.startMs;
              return (
                <div className="rough-cut-caption-row" key={cue.id}>
                  <div className="rough-cut-caption-times">
                    <Field
                      label={`Cue ${index + 1} start (ms)`}
                      type="number"
                      min={0}
                      max={43200000}
                      step={50}
                      value={cue.startMs}
                      hint={formatMs(cue.startMs)}
                      onChange={(value) => {
                        const num = Number(value);
                        updateCaption(cue.id, {
                          startMs: Number.isFinite(num)
                            ? Math.max(0, Math.round(num))
                            : 0,
                        });
                      }}
                    />
                    <Field
                      label={`Cue ${index + 1} end (ms)`}
                      type="number"
                      min={1}
                      max={43200000}
                      step={50}
                      value={cue.endMs}
                      hint={formatMs(cue.endMs)}
                      aria-invalid={invalidCue}
                      onChange={(value) => {
                        const num = Number(value);
                        updateCaption(cue.id, {
                          endMs: Number.isFinite(num)
                            ? Math.max(0, Math.round(num))
                            : 0,
                        });
                      }}
                    />
                    <Button
                      isIconOnly
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove caption cue ${index + 1}`}
                      onPress={() => removeCaption(cue)}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                  <Field
                    label={`Cue ${index + 1} text`}
                    value={cue.text}
                    maxLength={1000}
                    placeholder="On-screen English caption line…"
                    onChange={(text) => updateCaption(cue.id, { text })}
                  />
                  {invalidCue && (
                    <ErrorMessage error="Caption end time must follow start time." />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="form-section">
        <SectionHeading
          eyebrow="NLE HANDOFF"
          title="Export CapCut package"
          description="Download CapCut manifest, SRT subtitles, and EDL interchange in-browser anytime, or write a structured media bundle to disk via the daemon."
        />
        <div className="rough-cut-export-grid">
          <div className="rough-cut-export-card">
            <Subtitles size={20} />
            <h3>Download CapCut manifest, SRT &amp; EDL</h3>
            <p>
              Works offline in your browser without requiring the local daemon.
              Includes track markers, ordered bin refs, captions, and brief.
            </p>
            <div className="button-row">
              <Button
                variant="secondary"
                size="sm"
                onPress={() =>
                  downloadJson(
                    buildCapCutManifest(episode, workspace),
                    `${slug}-capcut-manifest.json`,
                  )
                }
              >
                <Download size={14} /> Manifest JSON
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={() =>
                  downloadText(
                    buildSrtSubtitles(episode),
                    `${slug}.srt`,
                    "application/x-subrip;charset=utf-8",
                  )
                }
              >
                <Download size={14} /> SRT captions
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onPress={() =>
                  downloadText(
                    buildTimelineEdl(episode, workspace),
                    `${slug}.edl`,
                  )
                }
              >
                <Download size={14} /> Timeline EDL
              </Button>
            </div>
          </div>

          <div className="rough-cut-export-card">
            <FolderOutput size={20} />
            <h3>Disk bundle via Local Companion Daemon</h3>
            {daemon?.connected ? (
              <>
                <p>
                  Writes organized folders (<code>01_A-Roll_and_AI_Takes/</code>{" "}
                  through <code>05_Captions_and_Script/</code>) inside your
                  paired workspace root.
                </p>
                <Button
                  className="accent-button"
                  size="sm"
                  isDisabled={exporting}
                  onPress={() => {
                    void handleDaemonCapCutExport();
                  }}
                >
                  <Scissors size={14} />
                  {exporting ? "Exporting…" : "Export CapCut package"}
                </Button>
              </>
            ) : (
              <p>
                Pair your Local Companion Daemon in{" "}
                <strong>Channel &amp; settings</strong> to copy local clips into
                a ready-to-import CapCut folder bundle on disk.
              </p>
            )}
          </div>
        </div>

        {exportError && <ErrorMessage error={exportError} />}
        {exportResult && (
          <div className="daemon-export-summary" role="status">
            <strong>
              <CheckCircle2 size={16} /> Exported to{" "}
              <code>{exportResult.exportRelativePath}</code>
            </strong>
            <p>
              {exportResult.copiedFiles.length} local file
              {exportResult.copiedFiles.length === 1 ? "" : "s"} packaged ·{" "}
              {exportResult.missingFiles.length} missing or cloud-only asset
              {exportResult.missingFiles.length === 1 ? "" : "s"}
            </p>
            {exportResult.copiedFiles.length > 0 && (
              <ul>
                {exportResult.copiedFiles.map((file) => (
                  <li key={file}>
                    <code>{file}</code>
                  </li>
                ))}
              </ul>
            )}
            {exportResult.missingFiles.length > 0 && (
              <ul className="missing-files-list">
                {exportResult.missingFiles.map((missing, index) => (
                  <li key={`${missing.title}-${index}`}>
                    <strong>{missing.title}:</strong> {missing.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="form-section">
        <SectionHeading
          eyebrow="LOCAL FFMPEG PREVIEW"
          title="Render rough-cut preview"
          description="Assemble linked local clips via native FFmpeg on your workstation without uploading large masters."
        />
        {daemon?.connected && daemon.ffmpegAvailable ? (
          <div className="rough-cut-render-box">
            <div className="form-grid">
              <Field
                label="Preview output filename"
                value={outputName}
                onChange={setOutputName}
                placeholder="rough-cut-preview.mp4"
                hint={`${localRenderClips.length} of ${roughCut.clips.length} clips have local workspace paths ready for FFmpeg.`}
              />
            </div>
            <div className="button-row">
              <Button
                className="accent-button"
                size="sm"
                isDisabled={
                  !localRenderClips.length ||
                  Boolean(
                    renderJob &&
                      ["queued", "running"].includes(renderJob.status),
                  )
                }
                onPress={() => {
                  void handleStartRender();
                }}
              >
                <Film size={14} /> Render rough-cut preview
              </Button>
              {renderJob &&
                ["queued", "running"].includes(renderJob.status) &&
                cancelDaemonJob && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      void cancelDaemonJob(renderJob.id).catch((cause) =>
                        setRenderError(errorText(cause)),
                      );
                    }}
                  >
                    <Square size={14} /> Cancel render
                  </Button>
                )}
            </div>

            {renderError && <ErrorMessage error={renderError} />}

            {renderJob && (
              <div className="daemon-job-banner" role="status">
                <div className="daemon-job-head">
                  <strong>
                    Render status: {humanize(renderJob.status)}
                  </strong>
                  <span>{renderJob.progress}%</span>
                </div>
                <div className="progress-track">
                  <span style={{ width: `${renderJob.progress}%` }} />
                </div>
                <div className="daemon-job-foot">
                  <span>{renderJob.message}</span>
                  {renderJob.outputRelativePath && (
                    <code>{renderJob.outputRelativePath}</code>
                  )}
                </div>
                {renderJob.status === "completed" &&
                  renderJob.outputRelativePath && (
                    <div className="button-row">
                      <Button
                        variant="secondary"
                        size="sm"
                        isDisabled={loadingPreview}
                        onPress={() => {
                          void handlePreviewRender();
                        }}
                      >
                        <Play size={14} />
                        {loadingPreview ? "Loading…" : "Preview rendered MP4"}
                      </Button>
                    </div>
                  )}
              </div>
            )}

            {previewBlobUrl && (
              <video
                className="resource-media"
                src={previewBlobUrl}
                controls
                preload="metadata"
              />
            )}
          </div>
        ) : (
          <div className="info-callout">
            <HardDrive size={19} />
            <p>
              {daemon?.connected
                ? "Local Companion Daemon is connected, but FFmpeg was not detected on your workstation PATH. Install FFmpeg to render rough-cut MP4 previews."
                : "Connect the Local Companion Daemon (with FFmpeg) in Channel & settings to render rough-cut MP4 previews directly from local clips."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
