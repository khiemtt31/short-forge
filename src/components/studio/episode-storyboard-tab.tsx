"use client";

import { Plus, Trash2 } from "lucide-react";
import { videoFormatSettings, type Episode, type Workspace } from "@/lib/domain";
import { removeItemWithConfirm, updateItemById } from "./list-utils";
import { MentionField } from "./mention-field";
import {
  Button,
  Checkbox,
  Field,
  SectionHeading,
  formatDuration,
  type Notify,
} from "./ui";

const BEAT_PALETTE = [
  "var(--sf-track-video, #f1815d)",
  "var(--sf-track-overlay, #af9ae4)",
  "var(--sf-track-audio, #86bbaa)",
  "var(--sf-beat-amber, #d6b471)",
  "var(--sf-beat-rose, #ce8caa)",
  "var(--sf-beat-slate, #7f9baa)",
] as const;

export function EpisodeStoryboardTab({
  draft,
  workspace,
  timingIssues,
  notify,
  onPatch,
}: {
  draft: Episode;
  workspace: Workspace;
  timingIssues: string[];
  notify: Notify;
  onPatch: (patch: Partial<Episode>) => void;
}) {
  const settings = videoFormatSettings[draft.format];
  const coveredSeconds = draft.beats.reduce(
    (total, beat) => total + Math.max(0, beat.end - beat.start),
    0,
  );
  const timelinePercent = (seconds: number) =>
    Math.max(
      0,
      Math.min(100, (seconds / Math.max(1, draft.durationSeconds)) * 100),
    );

  const addBeat = () => {
    const start = draft.beats.length
      ? Math.max(...draft.beats.map((beat) => beat.end))
      : 0;
    if (start >= draft.durationSeconds) {
      notify(
        "Extend the episode duration or shorten existing beats before adding another.",
        "error",
      );
      return;
    }
    const step = draft.format === "short" ? 3 : 30;
    onPatch({
      beats: [
        ...draft.beats,
        {
          id: crypto.randomUUID(),
          label: "New beat",
          start,
          end: Math.min(start + step, draft.durationSeconds),
          visual: "",
          dialogue: "",
          audio: "",
        },
      ],
    });
  };

  const updateBeat = (id: string, patch: Partial<Episode["beats"][number]>) =>
    onPatch({ beats: updateItemById(draft.beats, id, patch) });

  const removeBeat = (beat: Episode["beats"][number], index: number) => {
    const hasContent = Boolean(
      beat.label.trim() ||
        beat.visual.trim() ||
        beat.dialogue.trim() ||
        beat.audio.trim(),
    );
    const next = removeItemWithConfirm(
      draft.beats,
      beat.id,
      hasContent && `Remove beat “${beat.label || index + 1}”?`,
    );
    if (next) onPatch({ beats: next });
  };

  const updateChecklist = (
    id: string,
    patch: Partial<Episode["checklist"][number]>,
  ) => onPatch({ checklist: updateItemById(draft.checklist, id, patch) });

  const removeChecklistItem = (item: Episode["checklist"][number]) => {
    const next = removeItemWithConfirm(
      draft.checklist,
      item.id,
      item.label.trim() && `Remove checklist item “${item.label}”?`,
    );
    if (next) onPatch({ checklist: next });
  };

  return (
    <>
      <SectionHeading
        title="Storyboard"
        info="Write what we see, what we hear, and exactly when it happens."
        action={
          <Button
            variant="secondary"
            size="sm"
            isDisabled={draft.beats.length >= 200}
            onPress={addBeat}
          >
            <Plus size={15} /> Add beat
          </Button>
        }
      />

      <div className="timing-summary" role="status">
        <strong>Target {formatDuration(draft.durationSeconds)}</strong>
        <span>
          {draft.beats.length}/200 beats · Beat durations total{" "}
          {formatDuration(coveredSeconds)}
        </span>
        {timingIssues.length > 0 && (
          <ul>
            {timingIssues.map((issue, index) => (
              <li key={`${index}-${issue}`}>{issue}</li>
            ))}
          </ul>
        )}
      </div>

      <div
        className="story-timeline"
        role="img"
        aria-label={`Episode timeline preview, target ${formatDuration(draft.durationSeconds)}. Exact times are editable below.`}
      >
        {draft.beats.map((beat, index) => (
          <div
            key={beat.id}
            title={`${beat.label}: ${formatDuration(beat.start)}–${formatDuration(beat.end)}`}
            style={{
              left: `${timelinePercent(beat.start)}%`,
              width: `${timelinePercent(beat.end - beat.start)}%`,
              background: BEAT_PALETTE[index % BEAT_PALETTE.length],
            }}
          >
            <span>{beat.label}</span>
            <small>
              {formatDuration(beat.start)}–{formatDuration(beat.end)}
            </small>
          </div>
        ))}
      </div>

      {draft.beats.map((beat, index) => (
        <div className="beat-card" key={beat.id}>
          <div className="beat-number">
            {String(index + 1).padStart(2, "0")}
          </div>
          <div className="beat-fields">
            <div className="beat-top">
              <Field
                label="Beat name"
                value={beat.label}
                onChange={(label) => updateBeat(beat.id, { label })}
              />
              <Field
                label="Start (s)"
                type="number"
                min={0}
                max={settings.maxDuration}
                step={0.1}
                value={beat.start}
                hint={formatDuration(beat.start)}
                onChange={(value) =>
                  updateBeat(beat.id, { start: Number(value) })
                }
              />
              <Field
                label="End (s)"
                type="number"
                min={0}
                max={settings.maxDuration}
                step={0.1}
                value={beat.end}
                hint={formatDuration(beat.end)}
                onChange={(value) =>
                  updateBeat(beat.id, { end: Number(value) })
                }
              />
              <Button
                isIconOnly
                variant="ghost"
                aria-label={`Remove ${beat.label} beat`}
                onPress={() => removeBeat(beat, index)}
              >
                <Trash2 size={16} />
              </Button>
            </div>
            <MentionField
              label={`Visual action · ${beat.label}`}
              value={beat.visual}
              workspace={workspace}
              onChange={(visual) => updateBeat(beat.id, { visual })}
              placeholder="Camera, action, expressions — type @ to tag Models, Backgrounds, or Actions…"
            />
            <div className="form-grid">
              <MentionField
                label={`Dialogue · ${beat.label}`}
                value={beat.dialogue}
                workspace={workspace}
                placeholder="Dialogue — type @ to tag Voices or Characters…"
                onChange={(dialogue) => updateBeat(beat.id, { dialogue })}
              />
              <MentionField
                label={`Audio · ${beat.label}`}
                value={beat.audio}
                workspace={workspace}
                placeholder="Music & SFX — type @ to tag Music or SFX…"
                onChange={(audio) => updateBeat(beat.id, { audio })}
              />
            </div>
          </div>
        </div>
      ))}

      <div className="form-section">
        <SectionHeading
          title="Checklist"
          info="Track final assembly tasks before publishing."
        />
        {draft.checklist.map((item) => (
          <Checkbox
            key={item.id}
            label={item.label}
            checked={item.done}
            onChange={(done) => updateChecklist(item.id, { done })}
          />
        ))}
        <Button
          variant="ghost"
          size="sm"
          onPress={() =>
            onPatch({
              checklist: [
                ...draft.checklist,
                {
                  id: crypto.randomUUID(),
                  label: "New assembly task",
                  done: false,
                },
              ],
            })
          }
        >
          <Plus size={15} /> Add checklist item
        </Button>
        {draft.checklist.map((item, index) => (
          <div className="checklist-edit" key={item.id}>
            <Field
              label={`Checklist item ${index + 1}`}
              value={item.label}
              onChange={(label) => updateChecklist(item.id, { label })}
            />
            <Button
              variant="ghost"
              isIconOnly
              aria-label={`Remove checklist item ${index + 1}`}
              onPress={() => removeChecklistItem(item)}
            >
              <Trash2 size={15} />
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}
