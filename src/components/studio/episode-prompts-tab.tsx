"use client";

import { Copy, Plus, Sparkles, Trash2 } from "lucide-react";
import type {
  AiScene,
  AiTake,
  Episode,
  RoughCutClip,
  Workspace,
} from "@/lib/domain";
import { AiScenesSection } from "./ai-scenes-panel";
import {
  clampRoughCutDurationMs,
  nextTrackStartMs,
  removeItemWithConfirm,
  updateItemById,
} from "./list-utils";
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

  const showLongFormPrompts =
    draft.format === "long_form" || draft.dreamina.segments.length > 0;

  return (
    <>
      <SectionHeading
        title="Ready for the first frame."
        description={
          draft.format === "short"
            ? "Two connected 10-second parts. One consistent visual world."
            : "Plan the shots and scenes for a longer story. Generation remains a separate, creator-approved workflow."
        }
      />
      <div className="info-callout">
        <Sparkles size={19} />
        <p>
          These prompts are saved in Videlity. Generation runs through Dreamina
          in your separately authorized ChatGPT session. Your existing Dreamina
          access and credits apply there.
        </p>
      </div>

      {draft.format === "short" ? (
        <ShortPrompts
          dreamina={draft.dreamina}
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
            onChange={updateDreamina}
            notify={notify}
          />
        </details>
      )}

      {showLongFormPrompts && (
        <div className="form-section">
          <SectionHeading
            title="Long-form scene prompts"
            description={
              draft.format === "long_form"
                ? "Add at least one named scene and fill every scene prompt before production. Plan clip lengths, 16:9 framing, continuity, and assembly in each prompt."
                : "These scene prompts are preserved. Shorts use Part 1 and Part 2 for readiness."
            }
            action={
              <Button
                variant="secondary"
                size="sm"
                isDisabled={draft.dreamina.segments.length >= 200}
                onPress={addSegment}
              >
                <Plus size={15} /> Add scene prompt
              </Button>
            }
          />
          {!draft.dreamina.segments.length && (
            <p className="inline-empty">
              No scene prompts yet. Break your story into shots that can be
              produced and assembled in your external workflow.
            </p>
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
              <Field
                label={`Scene ${index + 1} prompt`}
                multiline
                value={segment.prompt}
                maxLength={30000}
                placeholder="Describe the scene, target clip length, 16:9 composition, references, camera, dialogue, and how it connects to the next shot."
                onChange={(prompt) => updateSegment(segment.id, { prompt })}
              />
              <Button
                variant="ghost"
                size="sm"
                onPress={() => {
                  void copyText(segment.prompt, notify);
                }}
              >
                <Copy size={14} /> Copy scene {index + 1}
              </Button>
            </section>
          ))}
          <p className="field-hint">
            {draft.dreamina.segments.length}/200 scene prompts. A scene prompt
            is a production plan, not a claim that Dreamina generates a
            full-length video in one pass.
          </p>
        </div>
      )}

      <Field
        label="Negative prompt & continuity constraints"
        multiline
        value={draft.dreamina.negativePrompt}
        onChange={(negativePrompt) => updateDreamina({ negativePrompt })}
        placeholder="No extra limbs, changing character design, random subtitles, watermarks…"
      />
      <p className="field-hint">
        {draft.format === "short"
          ? "The two planned clips total 20 seconds. Reconcile them with your storyboard, trims, and outro; the app does not automatically account for the difference."
          : "Reconcile scene coverage, narration, transitions, and outro against the full storyboard. Assemble and review the final video in your existing editing workflow."}
      </p>

      <AiScenesSection
        episode={draft}
        workspace={workspace}
        notify={notify}
        onChange={(aiScenes) =>
          onPatch({ aiScenes: aiScenes.length ? aiScenes : undefined })
        }
        onSendTakeToRoughCut={handleSendTakeToRoughCut}
      />
    </>
  );
}

function ShortPrompts({
  dreamina,
  onChange,
  notify,
}: {
  dreamina: Episode["dreamina"];
  onChange: (patch: Partial<Episode["dreamina"]>) => void;
  notify: Notify;
}) {
  return (
    <>
      <div className="prompt-section">
        <span className="prompt-part">
          Part 01 <i /> 10 seconds
        </span>
        <Field
          label="Dreamina Part 1 prompt"
          multiline
          value={dreamina.part1}
          onChange={(part1) => onChange({ part1 })}
          placeholder="Establish characters, setting, hook, and action. Specify 9:16 framing, approved reference images, camera movement, and the exact last frame."
        />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            void copyText(dreamina.part1, notify);
          }}
        >
          <Copy size={14} /> Copy Part 1
        </Button>
      </div>
      <div className="prompt-section">
        <span className="prompt-part">
          Part 02 <i /> 10 seconds
        </span>
        <Field
          label="Dreamina Part 2 prompt"
          multiline
          value={dreamina.part2}
          onChange={(part2) => onChange({ part2 })}
          placeholder="Continue from Part 1’s final frame. Preserve characters, voice, lighting, props, and camera logic. Deliver the reveal and twist."
        />
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            void copyText(dreamina.part2, notify);
          }}
        >
          <Copy size={14} /> Copy Part 2
        </Button>
      </div>
    </>
  );
}
