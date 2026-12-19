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
  type Resource,
  type RoughCut,
  type RoughCutCaption,
  type RoughCutClip,
  type Workspace,
} from "@/lib/domain";
import {
  nextTrackStartMs,
  parseNonNegInt,
  removeItemWithConfirm,
  safeSlug,
  updateItemById,
} from "./list-utils";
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
  video: "var(--sf-track-video, #f1815d)",
  overlay: "var(--sf-track-overlay, #af9ae4)",
  audio: "var(--sf-track-audio, #86bbaa)",
};

function parseVolume(value: string): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.min(2, Math.max(0, num)) : 1;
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
  const {
    daemon,
    exportCapCutToDaemon,
    startRoughCutJob,
    getDaemonJob,
    cancelDaemonJob,
    fetchLocalMediaBlobUrl,
  } = useStudio();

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

  const revokePreviewBlob = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      previewAbortRef.current?.abort();
      revokePreviewBlob();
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
        Math.max(
          max,
          clip.timelineStartMs + Math.max(0, clip.outMs - clip.inMs),
        ),
      episodeMs,
    );
  }, [episode.durationSeconds, roughCut.clips]);

  const addClip = () => {
    const clip: RoughCutClip = {
      id: crypto.randomUUID(),
      label: `Clip ${roughCut.clips.length + 1}`,
      track: "video",
      inMs: 0,
      outMs: 3000,
      timelineStartMs: nextTrackStartMs(roughCut.clips, "video"),
      volume: 1,
    };
    update({ clips: [...roughCut.clips, clip] });
  };

  const updateClip = (id: string, patch: Partial<RoughCutClip>) =>
    update({ clips: updateItemById(roughCut.clips, id, patch) });

  const removeClip = (clip: RoughCutClip) => {
    const hasContent = Boolean(
      clip.resourceId ||
        clip.localRelativePath ||
        clip.beatId ||
        clip.takeVersion?.trim(),
    );
    const nextClips = removeItemWithConfirm(
      roughCut.clips,
      clip.id,
      hasContent && `Remove rough-cut clip “${clip.label}”?`,
    );
    if (nextClips) update({ clips: nextClips });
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
    update({ captions: updateItemById(roughCut.captions, id, patch) });

  const removeCaption = (cue: RoughCutCaption) => {
    const nextCaptions = removeItemWithConfirm(
      roughCut.captions,
      cue.id,
      cue.text.trim() && `Remove caption cue “${cue.text.slice(0, 40)}”?`,
    );
    if (nextCaptions) update({ captions: nextCaptions });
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
    revokePreviewBlob();
    setPreviewBlobUrl("");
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
      revokePreviewBlob();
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

  return (
    <div className="rough-cut">
      <SectionHeading
        title="Rough-cut timeline & CapCut handoff"
        info="Map takes, B-roll, overlays, audio stems, and captions non-destructively onto your storyboard."
        action={
          <Button
            variant="secondary"
            size="sm"
            data-tour="roughcut-add-clip"
            isDisabled={roughCut.clips.length >= 500}
            onPress={addClip}
          >
            <Plus size={15} /> Add clip
          </Button>
        }
      />

      <TimelineLanes clips={roughCut.clips} maxTimelineMs={maxTimelineMs} />

      {!roughCut.clips.length ? (
        <p className="inline-empty">
          No rough-cut clips yet. Add clips here or push assets directly from
          the Edit Hub.
        </p>
      ) : (
        <div className="rough-cut-clip-list">
          {roughCut.clips.map((clip, index) => (
            <RoughCutClipCard
              key={clip.id}
              clip={clip}
              index={index}
              beats={episode.beats}
              resources={workspace.resources}
              onUpdate={(patch) => updateClip(clip.id, patch)}
              onRemove={() => removeClip(clip)}
            />
          ))}
        </div>
      )}

      <div className="form-section">
        <SectionHeading
          title="Captions & SRT cues"
          info="Edit timed English caption cues or seed them straight from your storyboard dialogue."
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
            {roughCut.captions.map((cue, index) => (
              <RoughCutCaptionRow
                key={cue.id}
                cue={cue}
                index={index}
                onUpdate={(patch) => updateCaption(cue.id, patch)}
                onRemove={() => removeCaption(cue)}
              />
            ))}
          </div>
        )}
      </div>

      <CapCutExportSection
        episode={episode}
        workspace={workspace}
        slug={safeSlug(episode.title)}
        daemonConnected={Boolean(daemon?.connected)}
        exporting={exporting}
        exportError={exportError}
        exportResult={exportResult}
        onDaemonExport={() => {
          void handleDaemonCapCutExport();
        }}
      />

      <RoughCutRenderSection
        daemonConnected={Boolean(daemon?.connected)}
        ffmpegAvailable={Boolean(daemon?.ffmpegAvailable)}
        outputName={outputName}
        onChangeOutputName={setOutputName}
        localClipCount={localRenderClips.length}
        totalClipCount={roughCut.clips.length}
        renderJob={renderJob}
        renderError={renderError}
        loadingPreview={loadingPreview}
        previewBlobUrl={previewBlobUrl}
        onStartRender={() => {
          void handleStartRender();
        }}
        onCancelRender={
          cancelDaemonJob
            ? (jobId) => {
                void cancelDaemonJob(jobId).catch((cause) =>
                  setRenderError(errorText(cause)),
                );
              }
            : undefined
        }
        onPreviewRender={() => {
          void handlePreviewRender();
        }}
      />
    </div>
  );
}

function TimelineLanes({
  clips,
  maxTimelineMs,
}: {
  clips: RoughCutClip[];
  maxTimelineMs: number;
}) {
  return (
    <div
      className="rough-cut-lanes"
      role="region"
      aria-label="Rough-cut track timeline"
    >
      {tracks.map((track) => {
        const trackClips = clips.filter((clip) => clip.track === track);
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
  );
}

function RoughCutClipCard({
  clip,
  index,
  beats,
  resources,
  onUpdate,
  onRemove,
}: {
  clip: RoughCutClip;
  index: number;
  beats: Episode["beats"];
  resources: Resource[];
  onUpdate: (patch: Partial<RoughCutClip>) => void;
  onRemove: () => void;
}) {
  const invalidRange = clip.outMs <= clip.inMs;

  return (
    <div className="rough-cut-clip-card">
      <div className="subsection-heading">
        <span className="field-hint">
          Clip {String(index + 1).padStart(2, "0")} · {humanize(clip.track)}
          {clip.takeVersion ? ` · ${clip.takeVersion}` : ""}
        </span>
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label={`Remove clip ${index + 1}`}
          onPress={onRemove}
        >
          <Trash2 size={15} />
        </Button>
      </div>

      <div className="form-grid">
        <Field
          label={`Clip ${index + 1} label`}
          value={clip.label}
          maxLength={120}
          onChange={(label) => onUpdate({ label })}
        />
        <SelectField
          label={`Clip ${index + 1} track`}
          value={clip.track}
          onChange={(value) =>
            onUpdate({ track: value as RoughCutClip["track"] })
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
          onChange={(value) => onUpdate({ beatId: value || undefined })}
        >
          <option value="">Unlinked</option>
          {beats.map((beat, beatIndex) => (
            <option key={beat.id} value={beat.id}>
              {beatIndex + 1}. {beat.label} ({beat.start}–{beat.end}s)
            </option>
          ))}
        </SelectField>
        <SelectField
          label={`Clip ${index + 1} workspace resource`}
          value={clip.resourceId ?? ""}
          onChange={(value) => {
            const chosen = resources.find((r) => r.id === value);
            onUpdate({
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
          {resources.map((resource) => (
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
            onUpdate({ localRelativePath: value.trim() ? value : undefined })
          }
        />
        <Field
          label={`Clip ${index + 1} take version`}
          value={clip.takeVersion ?? ""}
          placeholder="Veo Take 2, Flow v1…"
          maxLength={100}
          onChange={(value) =>
            onUpdate({ takeVersion: value.trim() ? value : undefined })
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
          onChange={(value) => onUpdate({ inMs: parseNonNegInt(value) })}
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
          onChange={(value) => onUpdate({ outMs: parseNonNegInt(value) })}
        />
        <Field
          label="Timeline start (ms)"
          type="number"
          min={0}
          max={43200000}
          step={50}
          value={clip.timelineStartMs}
          hint={formatMs(clip.timelineStartMs)}
          onChange={(value) =>
            onUpdate({ timelineStartMs: parseNonNegInt(value) })
          }
        />
        <Field
          label="Volume (0–2)"
          type="number"
          min={0}
          max={2}
          step={0.05}
          value={clip.volume}
          hint={`${Math.round(clip.volume * 100)}%`}
          onChange={(value) => onUpdate({ volume: parseVolume(value) })}
        />
      </div>

      {invalidRange && (
        <ErrorMessage error="Clip out time must be greater than in time." />
      )}
    </div>
  );
}

function RoughCutCaptionRow({
  cue,
  index,
  onUpdate,
  onRemove,
}: {
  cue: RoughCutCaption;
  index: number;
  onUpdate: (patch: Partial<RoughCutCaption>) => void;
  onRemove: () => void;
}) {
  const invalidCue = cue.endMs <= cue.startMs;

  return (
    <div className="rough-cut-caption-row">
      <div className="rough-cut-caption-times">
        <Field
          label={`Cue ${index + 1} start (ms)`}
          type="number"
          min={0}
          max={43200000}
          step={50}
          value={cue.startMs}
          hint={formatMs(cue.startMs)}
          onChange={(value) => onUpdate({ startMs: parseNonNegInt(value) })}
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
          onChange={(value) => onUpdate({ endMs: parseNonNegInt(value) })}
        />
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label={`Remove caption cue ${index + 1}`}
          onPress={onRemove}
        >
          <Trash2 size={15} />
        </Button>
      </div>
      <Field
        label={`Cue ${index + 1} text`}
        value={cue.text}
        maxLength={1000}
        placeholder="On-screen English caption line…"
        onChange={(text) => onUpdate({ text })}
      />
      {invalidCue && (
        <ErrorMessage error="Caption end time must follow start time." />
      )}
    </div>
  );
}

function CapCutExportSection({
  episode,
  workspace,
  slug,
  daemonConnected,
  exporting,
  exportError,
  exportResult,
  onDaemonExport,
}: {
  episode: Episode;
  workspace: Workspace;
  slug: string;
  daemonConnected: boolean;
  exporting: boolean;
  exportError: string;
  exportResult: CapCutExportResult | null;
  onDaemonExport: () => void;
}) {
  return (
    <div className="form-section">
      <SectionHeading
        title="Export CapCut package"
        info="Download CapCut manifest, SRT subtitles, and EDL interchange in-browser anytime, or write a structured media bundle to disk via the daemon."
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
              data-tour="roughcut-export-manifest"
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
          {daemonConnected ? (
            <>
              <p>
                Writes organized folders (<code>01_A-Roll_and_AI_Takes/</code>{" "}
                through <code>05_Captions_and_Script/</code>) inside your paired
                workspace root.
              </p>
              <Button
                className="accent-button"
                size="sm"
                isDisabled={exporting}
                onPress={onDaemonExport}
              >
                <Scissors size={14} />
                {exporting ? "Exporting…" : "Export CapCut package"}
              </Button>
            </>
          ) : (
            <p>
              Pair your Local Companion Daemon in{" "}
              <strong>Channel &amp; settings</strong> to copy local clips into a
              ready-to-import CapCut folder bundle on disk.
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
  );
}

function RoughCutRenderSection({
  daemonConnected,
  ffmpegAvailable,
  outputName,
  onChangeOutputName,
  localClipCount,
  totalClipCount,
  renderJob,
  renderError,
  loadingPreview,
  previewBlobUrl,
  onStartRender,
  onCancelRender,
  onPreviewRender,
}: {
  daemonConnected: boolean;
  ffmpegAvailable: boolean;
  outputName: string;
  onChangeOutputName: (value: string) => void;
  localClipCount: number;
  totalClipCount: number;
  renderJob: DaemonJob | null;
  renderError: string;
  loadingPreview: boolean;
  previewBlobUrl: string;
  onStartRender: () => void;
  onCancelRender?: (jobId: string) => void;
  onPreviewRender: () => void;
}) {
  const isRenderActive = Boolean(
    renderJob && ["queued", "running"].includes(renderJob.status),
  );

  return (
    <div className="form-section">
      <SectionHeading
        title="Render rough-cut preview"
        description="Assemble linked local clips via native FFmpeg on your workstation without uploading large masters."
      />
      {daemonConnected && ffmpegAvailable ? (
        <div className="rough-cut-render-box">
          <div className="form-grid">
            <Field
              label="Preview output filename"
              value={outputName}
              onChange={onChangeOutputName}
              placeholder="rough-cut-preview.mp4"
              hint={`${localClipCount} of ${totalClipCount} clips have local workspace paths ready for FFmpeg.`}
            />
          </div>
          <div className="button-row">
            <Button
              className="accent-button"
              size="sm"
              isDisabled={!localClipCount || isRenderActive}
              onPress={onStartRender}
            >
              <Film size={14} /> Render rough-cut preview
            </Button>
            {isRenderActive && renderJob && onCancelRender && (
              <Button
                variant="secondary"
                size="sm"
                onPress={() => onCancelRender(renderJob.id)}
              >
                <Square size={14} /> Cancel render
              </Button>
            )}
          </div>

          {renderError && <ErrorMessage error={renderError} />}

          {renderJob && (
            <div className="daemon-job-banner" role="status">
              <div className="daemon-job-head">
                <strong>Render status: {humanize(renderJob.status)}</strong>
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
                      onPress={onPreviewRender}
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
            {daemonConnected
              ? "Local Companion Daemon is connected, but FFmpeg was not detected on your workstation PATH. Install FFmpeg to render rough-cut MP4 previews."
              : "Connect the Local Companion Daemon (with FFmpeg) in Channel & settings to render rough-cut MP4 previews directly from local clips."}
          </p>
        </div>
      )}
    </div>
  );
}
