"use client";

import { Copy, Plus, Trash2 } from "lucide-react";
import {
  appendMentionContext,
  type AiScene,
  type AiTake,
  type Episode,
  type MusicCue,
  type RoughCutClip,
  type Workspace,
} from "@/lib/domain";
import { AiScenesSection } from "./ai-scenes-panel";
import {
  clampRoughCutDurationMs,
  nextTrackStartMs,
  removeItemWithConfirm,
  updateItemById,
} from "./list-utils";
import { MentionField } from "./mention-field";
import { MusicCuesSection } from "./music-panel";
import { Button, Field, SectionHeading, copyText, type Notify } from "./ui";

function buildRoughCutClipFromTake(
  take: AiTake,
  scene: AiScene,
  existingClips: RoughCutClip[],
  workspace: Workspace,
): RoughCutClip {
  const linkedResource = take.resourceId
    ? workspace.resources.find((resource) => resource.id === take.resourceId)
    : undefined;
  const localRelativePath =
    take.localRelativePath || linkedResource?.localRelativePath;
  const durationMs = clampRoughCutDurationMs(
    linkedResource?.durationMs,
    Math.round((scene.targetDurationSec ?? 5) * 1000),
  );

  return {
    id: crypto.randomUUID(),
    label: `${scene.label} (${take.label})`.slice(0, 120),
    track: "video",
    ...(take.resourceId ? { resourceId: take.resourceId } : {}),
    ...(localRelativePath ? { localRelativePath } : {}),
    inMs: 0,
    outMs: Math.max(1000, durationMs),
    timelineStartMs: nextTrackStartMs(existingClips, "video"),
    volume: 1,
    takeVersion: take.label.slice(0, 100),
  };
}

export function EpisodePromptsTab({
  draft,
  workspace,
  notify,
  onPatch,
}: {
  draft: Episode;
  workspace: Workspace;
  notify: Notify;
  onPatch: (patch: Partial<Episode>) => void;
}) {
  const updateDreamina = (patch: Partial<Episode["dreamina"]>) =>
    onPatch({ dreamina: { ...draft.dreamina, ...patch } });

  const updateSegment = (
    id: string,
    patch: { label?: string; prompt?: string },
  ) =>
    updateDreamina({
      segments: updateItemById(draft.dreamina.segments, id, patch),
    });

  const addSegment = () =>
    updateDreamina({
      segments: [
        ...draft.dreamina.segments,
        {
          id: crypto.randomUUID(),
          label: `Scene ${draft.dreamina.segments.length + 1}`,
          prompt: "",
        },
      ],
    });

  const removeSegment = (id: string) => {
    const segment = draft.dreamina.segments.find((item) => item.id === id);
    if (!segment) return;
    const hasContent = Boolean(segment.prompt.trim() || segment.label.trim());
    const nextSegments = removeItemWithConfirm(
      draft.dreamina.segments,
      id,
      hasContent && `Remove “${segment.label || "this scene"}” and its prompt?`,
    );
    if (nextSegments) updateDreamina({ segments: nextSegments });
  };

  const handleSendTakeToRoughCut = (take: AiTake, scene: AiScene) => {
    const existing = draft.roughCut ?? { clips: [], captions: [] };
    const clip = buildRoughCutClipFromTake(
      take,
      scene,
      existing.clips,
      workspace,
    );
    onPatch({
      roughCut: {
        ...existing,
        clips: [...existing.clips, clip],
        updatedAt: new Date().toISOString(),
      },
    });
    notify(`Added “${clip.label}” to the Rough cut & CapCut timeline.`);
  };

  const handleSendMusicCueToRoughCut = (cue: MusicCue) => {
    const existing = draft.roughCut ?? { clips: [], captions: [] };
    const linkedResource = cue.resourceId
      ? workspace.resources.find((resource) => resource.id === cue.resourceId)
      : undefined;
    const localRelativePath =
      cue.localRelativePath || linkedResource?.localRelativePath;
    const durationMs = clampRoughCutDurationMs(
      linkedResource?.durationMs,
      Math.round((cue.targetDurationSec ?? 15) * 1000),
    );
    const clip: RoughCutClip = {
      id: crypto.randomUUID(),
      label: cue.label.slice(0, 120),
      track: "audio",
      ...(cue.resourceId ? { resourceId: cue.resourceId } : {}),
      ...(localRelativePath ? { localRelativePath } : {}),
      inMs: 0,
      outMs: Math.max(1000, durationMs),
      timelineStartMs: nextTrackStartMs(existing.clips, "audio"),
      volume: 0.7,
    };
    onPatch({
      roughCut: {
        ...existing,
        clips: [...existing.clips, clip],
        updatedAt: new Date().toISOString(),
      },
    });
    notify(`Added “${clip.label}” to the audio track.`);
  };

  const showLongFormPrompts =
    draft.format === "long_form" || draft.dreamina.segments.length > 0;

  return (
    <>
      <SectionHeading
        title="Flow & Music"
        info={
          draft.format === "short"
            ? "Two connected 10-second shots for Google Flow / Veo, plus optional Gemini Veo API and Google Flow Music / Lyria cues."
            : "Plan shots, scenes, and music cues for Google Flow / Veo and Google Flow Music / Lyria."
        }
      />

      {draft.format === "short" ? (
        <ShortPrompts
          dreamina={draft.dreamina}
          workspace={workspace}
          onChange={updateDreamina}
          notify={notify}
        />
      ) : (
        <details className="retained-prompts">
          <summary>
            Preserved Short prompts · not used for long-form readiness
          </summary>
          <ShortPrompts
            dreamina={draft.dreamina}
            workspace={workspace}
            onChange={updateDreamina}
            notify={notify}
          />
        </details>
      )}

      {showLongFormPrompts && (
        <div className="form-section">
          <SectionHeading
            title="Scene prompts"
            info={
              draft.format === "long_form"
                ? "Add at least one named scene and fill every scene prompt before production."
                : "Preserved from long-form. Shorts use Part 1 and Part 2 for readiness."
            }
            action={
              <Button
                variant="secondary"
                size="sm"
                aria-label="Add scene prompt"
                isDisabled={draft.dreamina.segments.length >= 200}
                onPress={addSegment}
              >
                <Plus size={15} /> Add
              </Button>
            }
          />
          {!draft.dreamina.segments.length && (
            <div className="inline-empty-action">
              <Button
                variant="ghost"
                size="sm"
                isDisabled={draft.dreamina.segments.length >= 200}
                onPress={addSegment}
              >
                <Plus size={15} aria-hidden="true" /> Add first scene
              </Button>
            </div>
          )}
          {draft.dreamina.segments.map((segment, index) => (
            <section
              className="prompt-section"
              key={segment.id}
              aria-label={`Scene prompt ${index + 1}`}
            >
              <div className="subsection-heading">
                <span className="prompt-part">
                  Scene {String(index + 1).padStart(2, "0")}
                </span>
                <Button
                  variant="ghost"
                  isIconOnly
                  size="sm"
                  aria-label={`Remove scene prompt ${index + 1}`}
                  onPress={() => removeSegment(segment.id)}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
              <Field
                label={`Scene ${index + 1} label`}
                value={segment.label}
                maxLength={100}
                onChange={(label) => updateSegment(segment.id, { label })}
              />
              <MentionField
                label={`Scene ${index + 1} prompt`}
                value={segment.prompt}
                workspace={workspace}
                maxLength={30000}
                placeholder="Describe the scene, target clip length, 16:9 composition, references, camera, dialogue, and @tag reusable sources…"
                onChange={(prompt) => updateSegment(segment.id, { prompt })}
              />
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  void copyText(
                    appendMentionContext(segment.prompt, workspace),
                    notify,
                  );
                }}
              >
                <Copy size={14} /> Copy scene {index + 1}
              </Button>
            </section>
          ))}
          <p className="field-hint">
            {draft.dreamina.segments.length}/200 scene prompts. A scene prompt
            is a production plan, not a claim that Google Flow generates a
            full-length video in one pass.
          </p>
        </div>
      )}

      <MentionField
        label="Constraints"
        info={
          draft.format === "short"
            ? "The two planned clips total 20 seconds. Reconcile them with your storyboard, trims, and outro; the app does not automatically account for the difference."
            : "Reconcile scene coverage, narration, transitions, and outro against the full storyboard."
        }
        infoLabel="About constraints and timing reconciliation"
        value={draft.dreamina.negativePrompt}
        workspace={workspace}
        onChange={(negativePrompt) => updateDreamina({ negativePrompt })}
        placeholder="No extra limbs, changing character design, random subtitles, watermarks…"
      />

      <AiScenesSection
        episode={draft}
        workspace={workspace}
        notify={notify}
        onChange={(aiScenes) =>
          onPatch({ aiScenes: aiScenes.length ? aiScenes : undefined })
        }
        onSendTakeToRoughCut={handleSendTakeToRoughCut}
      />

      <MusicCuesSection
        episode={draft}
        workspace={workspace}
        notify={notify}
        onChange={(musicCues) =>
          onPatch({ musicCues: musicCues.length ? musicCues : undefined })
        }
        onSendCueToRoughCut={handleSendMusicCueToRoughCut}
      />
    </>
  );
}

function ShortPrompts({
  dreamina,
  workspace,
  onChange,
  notify,
}: {
  dreamina: Episode["dreamina"];
  workspace: Workspace;
  onChange: (patch: Partial<Episode["dreamina"]>) => void;
  notify: Notify;
}) {
  return (
    <>
      <div className="prompt-section">
        <span className="prompt-part">
          Shot 01 <i /> 10 seconds
        </span>
        <MentionField
          label="Flow Shot 1 prompt"
          value={dreamina.part1}
          workspace={workspace}
          onChange={(part1) => onChange({ part1 })}
          placeholder="Establish characters, setting, hook, and action. Type @ to tag Models, Backgrounds, Actions, Voices, or Music…"
        />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            void copyText(appendMentionContext(dreamina.part1, workspace), notify);
          }}
        >
          <Copy size={14} /> Copy Shot 1
        </Button>
      </div>
      <div className="prompt-section">
        <span className="prompt-part">
          Shot 02 <i /> 10 seconds
        </span>
        <MentionField
          label="Flow Shot 2 prompt"
          value={dreamina.part2}
          workspace={workspace}
          onChange={(part2) => onChange({ part2 })}
          placeholder="Continue from Shot 1’s final frame. Type @ to tag Models, Backgrounds, Actions, Voices, or Music…"
        />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            void copyText(appendMentionContext(dreamina.part2, workspace), notify);
          }}
        >
          <Copy size={14} /> Copy Shot 2
        </Button>
      </div>
    </>
  );
}
