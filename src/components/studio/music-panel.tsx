"use client";

import {
  AudioLines,
  Copy,
  ExternalLink,
  Music,
  Plus,
  Scissors,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  appendMentionContext,
  buildGoogleFlowMusicPromptPack,
  musicProviders,
  type Episode,
  type MusicCue,
  type MusicProvider,
  type Workspace,
} from "@/lib/domain";
import { removeItemWithConfirm, updateItemById } from "./list-utils";
import { MentionField } from "./mention-field";
import {
  Button,
  Field,
  SectionHeading,
  SelectField,
  Tooltip,
  copyText,
  errorText,
  humanize,
  type Notify,
} from "./ui";

const musicProviderLabels: Record<MusicProvider, string> = {
  google_flow_music: "Google Flow Music (Browser)",
  lyria_api: "Gemini Lyria API (BYO key)",
};

type LyriaStatus = {
  kind: "info" | "error";
  text: string;
  audioUrl?: string;
};

export function MusicCuesSection({
  episode,
  workspace,
  notify,
  onChange,
  onSendCueToRoughCut,
}: {
  episode: Episode;
  workspace: Workspace;
  notify: Notify;
  onChange: (cues: MusicCue[]) => void;
  onSendCueToRoughCut: (cue: MusicCue) => void;
}) {
  const cues = episode.musicCues ?? [];
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusByCue, setStatusByCue] = useState<Record<string, LyriaStatus>>(
    {},
  );
  const mountedRef = useRef(true);
  const objectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    const urls = objectUrlsRef.current;
    return () => {
      mountedRef.current = false;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.length = 0;
    };
  }, []);

  const addCue = () => {
    const next: MusicCue = {
      id: crypto.randomUUID(),
      label: `Music cue ${cues.length + 1}`,
      provider: "google_flow_music",
      prompt: "",
      targetDurationSec: Math.min(30, episode.durationSeconds),
      notes: "",
    };
    onChange([...cues, next]);
  };

  const updateCue = (id: string, patch: Partial<MusicCue>) =>
    onChange(updateItemById(cues, id, patch));

  const removeCue = (cue: MusicCue) => {
    const hasContent = Boolean(
      cue.prompt.trim() ||
        cue.notes.trim() ||
        cue.localRelativePath ||
        cue.externalUrl,
    );
    const next = removeItemWithConfirm(
      cues,
      cue.id,
      hasContent && `Remove music cue “${cue.label}”?`,
    );
    if (next) onChange(next);
  };

  const generateWithLyria = async (cue: MusicCue) => {
    if (!cue.prompt.trim()) {
      const text = "Write a music prompt before calling Gemini Lyria API.";
      setStatusByCue((prev) => ({
        ...prev,
        [cue.id]: { kind: "error", text },
      }));
      notify(text, "error");
      return;
    }

    setBusyId(cue.id);
    setStatusByCue((prev) => {
      const rest = { ...prev };
      delete rest[cue.id];
      return rest;
    });

    try {
      const response = await fetch("/api/ai/lyria", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          episodeId: episode.id,
          cueId: cue.id,
          prompt: appendMentionContext(cue.prompt.trim(), workspace, 30000),
          model:
            (cue.targetDurationSec ?? 30) <= 30
              ? "lyria-3-clip-preview"
              : "lyria-3.5",
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        mimeType?: string;
        audioBase64?: string;
        model?: string;
      };

      if (!response.ok || !payload.audioBase64) {
        const text =
          payload.error ||
          `Gemini Lyria API unavailable (${response.status}). Use Google Flow Music directly.`;
        if (mountedRef.current) {
          setStatusByCue((prev) => ({
            ...prev,
            [cue.id]: { kind: "error", text },
          }));
        }
        notify(text, "error");
        return;
      }

      const bytes = Uint8Array.from(atob(payload.audioBase64), (char) =>
        char.charCodeAt(0),
      );
      const blob = new Blob([bytes], {
        type: payload.mimeType || "audio/mpeg",
      });
      const audioUrl = URL.createObjectURL(blob);
      objectUrlsRef.current.push(audioUrl);
      if (mountedRef.current) {
        setStatusByCue((prev) => ({
          ...prev,
          [cue.id]: {
            kind: "info",
            text: `Generated with ${payload.model || "Gemini Lyria"}. Download and store in your Resource library or local music folder.`,
            audioUrl,
          },
        }));
      }
      notify("Music preview generated via Gemini Lyria API.");
    } catch (cause) {
      const text = errorText(cause);
      if (mountedRef.current) {
        setStatusByCue((prev) => ({
          ...prev,
          [cue.id]: { kind: "error", text },
        }));
      }
      notify(text, "error");
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  };

  return (
    <div className="form-section music-cues">
      <SectionHeading
        title="Music"
        info="Copy a music prompt pack for your authorized Google Flow Music session (flowmusic.google), or call the optional server-only Gemini Lyria API when GEMINI_API_KEY is configured."
        action={
          <div className="button-row single-row-actions">
            <Tooltip label="Open Flow Music">
              <a
                className="button button-sm button-ghost icon-action-btn"
                href="https://flowmusic.google"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open Flow Music"
              >
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </Tooltip>
            <Tooltip label="Copy music prompt pack" align="right">
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                aria-label="Copy music prompt pack"
                onPress={() => {
                  void copyText(
                    buildGoogleFlowMusicPromptPack(episode, workspace),
                    notify,
                  );
                }}
              >
                <Copy size={15} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Add music cue"
              isDisabled={cues.length >= 100}
              onPress={addCue}
            >
              <Plus size={14} aria-hidden="true" /> Add
            </Button>
          </div>
        }
      />

      {!cues.length ? (
        <div className="inline-empty-action">
          <Button
            variant="ghost"
            size="sm"
            isDisabled={cues.length >= 100}
            onPress={addCue}
          >
            <Plus size={15} aria-hidden="true" /> Add cue
          </Button>
        </div>
      ) : (
        <div className="ai-scene-list">
          {cues.map((cue, index) => {
            const banner = statusByCue[cue.id];
            const isBusy = busyId === cue.id;
            return (
              <section
                className="ai-scene-card"
                key={cue.id}
                aria-label={`Music cue ${index + 1}`}
              >
                <div className="subsection-heading">
                  <span className="prompt-part">
                    <Music size={13} aria-hidden="true" /> Cue{" "}
                    {String(index + 1).padStart(2, "0")} <i />{" "}
                    {musicProviderLabels[cue.provider]}
                  </span>
                  <Button
                    isIconOnly
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove music cue ${index + 1}`}
                    onPress={() => removeCue(cue)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </Button>
                </div>

                <div className="form-grid three-columns">
                  <Field
                    label={`Music cue ${index + 1} label`}
                    value={cue.label}
                    maxLength={120}
                    onChange={(label) => updateCue(cue.id, { label })}
                  />
                  <SelectField
                    label={`Music cue ${index + 1} provider`}
                    value={cue.provider}
                    onChange={(value) =>
                      updateCue(cue.id, { provider: value as MusicProvider })
                    }
                  >
                    {musicProviders.map((provider) => (
                      <option key={provider} value={provider}>
                        {musicProviderLabels[provider]}
                      </option>
                    ))}
                  </SelectField>
                  <Field
                    label={`Music cue ${index + 1} duration (s)`}
                    type="number"
                    min={5}
                    max={300}
                    step={1}
                    value={cue.targetDurationSec ?? ""}
                    onChange={(value) => {
                      if (!value.trim()) {
                        updateCue(cue.id, { targetDurationSec: undefined });
                        return;
                      }
                      const num = Number(value);
                      updateCue(cue.id, {
                        targetDurationSec: Number.isFinite(num)
                          ? Math.min(300, Math.max(5, num))
                          : undefined,
                      });
                    }}
                  />
                </div>

                <MentionField
                  label={`Music cue ${index + 1} prompt`}
                  value={cue.prompt}
                  workspace={workspace}
                  maxLength={30000}
                  placeholder="Genre, tempo, instrumentation, mood, vocal/instrumental direction — type @ to tag reusable Music or Voices…"
                  onChange={(prompt) => updateCue(cue.id, { prompt })}
                />

                <div className="form-grid three-columns">
                  <SelectField
                    label={`Music cue ${index + 1} resource`}
                    value={cue.resourceId ?? ""}
                    onChange={(resourceId) =>
                      updateCue(cue.id, {
                        resourceId: resourceId || undefined,
                      })
                    }
                  >
                    <option value="">None</option>
                    {workspace.resources.map((resource) => (
                      <option key={resource.id} value={resource.id}>
                        {resource.title} ({humanize(resource.kind)})
                      </option>
                    ))}
                  </SelectField>
                  <Field
                    label={`Music cue ${index + 1} local path`}
                    value={cue.localRelativePath ?? ""}
                    placeholder="episodes/<id>/music/bed.mp3"
                    onChange={(value) =>
                      updateCue(cue.id, {
                        localRelativePath: value.trim() ? value : undefined,
                      })
                    }
                  />
                  <Field
                    label={`Music cue ${index + 1} URL`}
                    type="url"
                    value={cue.externalUrl ?? ""}
                    placeholder="https://…"
                    onChange={(value) =>
                      updateCue(cue.id, {
                        externalUrl: value.trim() ? value : undefined,
                      })
                    }
                  />
                </div>

                <div className="button-row ai-scene-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => {
                      void copyText(
                        appendMentionContext(cue.prompt, workspace),
                        notify,
                      );
                    }}
                  >
                    <Copy size={14} aria-hidden="true" /> Copy cue prompt
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={isBusy}
                    onPress={() => {
                      void generateWithLyria(cue);
                    }}
                  >
                    <AudioLines size={14} aria-hidden="true" />
                    {isBusy
                      ? "Contacting Lyria API…"
                      : "Generate via Gemini Lyria API"}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => onSendCueToRoughCut(cue)}
                  >
                    <Scissors size={14} aria-hidden="true" /> Send to rough cut
                  </Button>
                </div>

                {banner && (
                  <div
                    className={
                      banner.kind === "error" ? "form-error" : "info-callout"
                    }
                    role={banner.kind === "error" ? "alert" : "status"}
                  >
                    <div>
                      <p>{banner.text}</p>
                      {banner.audioUrl && (
                        <audio
                          className="resource-audio"
                          src={banner.audioUrl}
                          controls
                          preload="metadata"
                        />
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
