"use client";

import { Check, FileCheck2, Plus, Trash2 } from "lucide-react";
import {
  episodeStatuses,
  videoFormats,
  videoFormatSettings,
  type Episode,
  type VideoFormat,
  type Workspace,
} from "@/lib/domain";
import {
  removeItemWithConfirm,
  toggleIdInList,
  updateItemById,
} from "./list-utils";
import {
  Button,
  Checkbox,
  Field,
  SectionHeading,
  SelectField,
  formatDuration,
  humanize,
} from "./ui";

export function EpisodeBriefTab({
  draft,
  workspace,
  invalidDuration,
  onPatch,
}: {
  draft: Episode;
  workspace: Workspace;
  invalidDuration: boolean;
  onPatch: (patch: Partial<Episode>) => void;
}) {
  const settings = videoFormatSettings[draft.format];

  const toggleId = (key: "characterIds" | "resourceIds", id: string) =>
    onPatch({ [key]: toggleIdInList(draft[key], id) });

  const updateFact = (
    id: string,
    patch: Partial<Episode["facts"][number]>,
  ) => onPatch({ facts: updateItemById(draft.facts, id, patch) });

  const removeFact = (fact: Episode["facts"][number], index: number) => {
    const hasContent = Boolean(
      fact.claim.trim() || fact.sourceUrl.trim() || fact.notes.trim(),
    );
    const next = removeItemWithConfirm(
      draft.facts,
      fact.id,
      hasContent && `Remove fact ${index + 1}?`,
    );
    if (next) onPatch({ facts: next });
  };

  return (
    <>
      <SectionHeading
        title="The spark & the story"
        description="One clear concept. A hook that makes people stay. An ending they won’t see coming."
      />
      <div className="form-grid">
        <Field
          label="Episode title"
          value={draft.title}
          onChange={(title) => onPatch({ title })}
          maxLength={200}
        />
        <Field
          label="Topic"
          value={draft.topic}
          onChange={(topic) => onPatch({ topic })}
          placeholder="Science, history, technology…"
        />
        <SelectField
          label="Video format"
          value={draft.format}
          onChange={(value) => {
            const format = value as VideoFormat;
            onPatch({
              format,
              aspectRatio: videoFormatSettings[format].aspectRatio,
            });
          }}
        >
          {videoFormats.map((value) => (
            <option key={value} value={value}>
              {videoFormatSettings[value].label} ·{" "}
              {videoFormatSettings[value].aspectRatio}
            </option>
          ))}
        </SelectField>
        <Field
          label="Duration in seconds"
          type="number"
          min={settings.minDuration}
          max={settings.maxDuration}
          step={1}
          value={draft.durationSeconds}
          onChange={(value) => onPatch({ durationSeconds: Number(value) })}
          hint={`${formatDuration(draft.durationSeconds)} runtime · ${settings.minDuration}–${settings.maxDuration.toLocaleString("en-US")} seconds`}
          aria-invalid={invalidDuration}
        />
        <SelectField
          label="Stage"
          value={draft.status}
          onChange={(status) =>
            onPatch({ status: status as Episode["status"] })
          }
        >
          {episodeStatuses.map((value) => (
            <option key={value} value={value}>
              {humanize(value)}
            </option>
          ))}
        </SelectField>
      </div>

      <div
        className={`format-notice ${invalidDuration ? "needs-attention" : ""}`}
        role="status"
      >
        <strong>
          {settings.label} · {draft.aspectRatio}
        </strong>
        <p>
          Changing format keeps your runtime, storyboard, both Short prompts,
          and long-form scene prompts. Nothing is automatically shortened or
          rewritten.
          {invalidDuration &&
            ` Set a whole-second duration between ${settings.minDuration} and ${settings.maxDuration.toLocaleString("en-US")} seconds for this format, and adjust any beats that no longer fit, before saving.`}
        </p>
      </div>

      <Field
        label="Core concept"
        multiline
        value={draft.concept}
        onChange={(concept) => onPatch({ concept })}
        placeholder="What’s the central idea this video explores?"
      />
      <Field
        label="Opening hook"
        multiline
        value={draft.hook}
        onChange={(hook) => onPatch({ hook })}
        placeholder="The first second should make someone curious."
      />
      <Field
        label="Story & unexpected twist"
        multiline
        value={draft.synopsis}
        onChange={(synopsis) => onPatch({ synopsis })}
        placeholder="What happens, what do we learn, and where does it all go sideways?"
      />

      <div className="form-section">
        <SectionHeading
          title="Pick your cast"
          description="Their reference notes will travel with the production brief."
        />
        <div className="cast-picker">
          {workspace.characters.map((character) => (
            <button
              key={character.id}
              aria-pressed={draft.characterIds.includes(character.id)}
              className={
                draft.characterIds.includes(character.id) ? "selected" : ""
              }
              onClick={() => toggleId("characterIds", character.id)}
            >
              <span
                style={{
                  background: `${character.color}20`,
                  color: character.color,
                }}
              >
                {character.name[0]}
              </span>
              <strong>{character.name}</strong>
              {draft.characterIds.includes(character.id) && (
                <Check size={14} />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="form-section">
        <SectionHeading
          title="Keep the facts straight"
          description="Comedy can be absurd. The knowledge should be accurate."
          action={
            <Button
              variant="secondary"
              size="sm"
              onPress={() =>
                onPatch({
                  facts: [
                    ...draft.facts,
                    {
                      id: crypto.randomUUID(),
                      claim: "",
                      sourceUrl: "",
                      verified: false,
                      notes: "",
                    },
                  ],
                })
              }
            >
              <Plus size={15} /> Add fact
            </Button>
          }
        />
        {!draft.facts.length && (
          <p className="inline-empty">
            No claims yet. Add an educational fact and its source before
            production.
          </p>
        )}
        {draft.facts.map((fact, index) => (
          <div className="fact-card" key={fact.id}>
            <div className="subsection-heading">
              <span className="field-hint">
                Fact {String(index + 1).padStart(2, "0")}
              </span>
              <Button
                isIconOnly
                variant="ghost"
                size="sm"
                aria-label={`Remove fact ${index + 1}`}
                onPress={() => removeFact(fact, index)}
              >
                <Trash2 size={15} />
              </Button>
            </div>
            <Field
              label={`Claim ${index + 1}`}
              multiline
              value={fact.claim}
              onChange={(claim) => updateFact(fact.id, { claim })}
            />
            <Field
              label={`Source URL ${index + 1}`}
              type="url"
              value={fact.sourceUrl}
              onChange={(sourceUrl) => updateFact(fact.id, { sourceUrl })}
              placeholder="https://…"
            />
            <Field
              label={`Fact-check notes ${index + 1}`}
              value={fact.notes}
              onChange={(notes) => updateFact(fact.id, { notes })}
            />
            <Checkbox
              label="I checked this claim against the linked source"
              checked={fact.verified}
              onChange={(verified) => updateFact(fact.id, { verified })}
            />
          </div>
        ))}
      </div>

      <div className="form-section">
        <SectionHeading
          title="Resources for this episode"
          description="Attach references, voices, music, or your existing outro."
        />
        {workspace.resources.length ? (
          <div className="resource-checklist">
            {workspace.resources.map((resource) => (
              <Checkbox
                key={resource.id}
                label={`${resource.title} · ${humanize(resource.category)}`}
                checked={draft.resourceIds.includes(resource.id)}
                onChange={() => toggleId("resourceIds", resource.id)}
              />
            ))}
          </div>
        ) : (
          <p className="inline-empty">
            Add resources in the Resource library, then link them here.
          </p>
        )}
      </div>

      <Field
        label="Creator notes"
        multiline
        value={draft.notes}
        onChange={(notes) => onPatch({ notes })}
      />
    </>
  );
}

export function EpisodePublishingTab({
  draft,
  onPatch,
}: {
  draft: Episode;
  onPatch: (patch: Partial<Episode>) => void;
}) {
  const updatePublishing = (patch: Partial<Episode["publishing"]>) =>
    onPatch({ publishing: { ...draft.publishing, ...patch } });

  const updateMetrics = (patch: Partial<Episode["metrics"]>) =>
    onPatch({ metrics: { ...draft.metrics, ...patch } });

  return (
    <>
      <SectionHeading
        title="Give it a good send-off."
        description="Prepare your metadata here. Publishing stays under your control."
      />
      <Field
        label="YouTube title"
        value={draft.publishing.title}
        onChange={(title) => updatePublishing({ title })}
      />
      <Field
        label="Description"
        multiline
        value={draft.publishing.description}
        onChange={(description) => updatePublishing({ description })}
      />
      <Field
        label="Hashtags"
        value={draft.publishing.hashtags.join(" ")}
        onChange={(value) =>
          updatePublishing({ hashtags: value.split(/\s+/).filter(Boolean) })
        }
        placeholder={
          draft.format === "short"
            ? "#OopsProtocol #Science #Shorts"
            : "#OopsProtocol #Science"
        }
      />
      <div className="form-grid">
        <Field
          label="Planned publish date"
          type="datetime-local"
          value={draft.publishing.scheduledAt}
          onChange={(scheduledAt) => updatePublishing({ scheduledAt })}
        />
        <Field
          label="Published video URL"
          type="url"
          value={draft.publishing.publishedUrl}
          onChange={(publishedUrl) => updatePublishing({ publishedUrl })}
          placeholder={
            draft.format === "short"
              ? "https://youtube.com/shorts/…"
              : "https://www.youtube.com/watch?v=…"
          }
        />
      </div>
      <div className="info-callout">
        <FileCheck2 size={18} />
        <p>
          This records your publishing plan. It does not schedule or upload to
          YouTube. Add the real video URL after you publish.
        </p>
      </div>
      <div className="form-section">
        <SectionHeading
          title="Learn from what lands."
          description="Record actual channel metrics. No estimates or sample performance."
        />
        <div className="form-grid three-columns">
          <Field
            label="Views"
            type="number"
            min={0}
            value={draft.metrics.views}
            onChange={(value) => updateMetrics({ views: Number(value) })}
          />
          <Field
            label="Likes"
            type="number"
            min={0}
            value={draft.metrics.likes}
            onChange={(value) => updateMetrics({ likes: Number(value) })}
          />
          <Field
            label="Retention (%)"
            type="number"
            min={0}
            max={100}
            step={0.1}
            value={draft.metrics.retention}
            onChange={(value) => updateMetrics({ retention: Number(value) })}
          />
        </div>
      </div>
    </>
  );
}
