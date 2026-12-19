"use client";

import { AlertTriangle, Check, Download, GitMerge } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import {
  useStudio,
  type ConflictState,
} from "@/lib/client/studio-provider";
import {
  computeWorkspaceDiff,
  getResourceBinCategory,
  getResourceFormatScope,
  videoFormatSettings,
  workspaceSchema,
  type Character,
  type Episode,
  type EpisodeTemplate,
  type Resource,
  type Workspace,
  type WorkspaceEntityDiff,
} from "@/lib/domain";
import {
  Button,
  Dialog,
  ErrorMessage,
  downloadJson,
  errorText,
  formatDuration,
  humanize,
  type Notify,
} from "./ui";

type Side = "local" | "remote";

function defaultSide<T>(entry: WorkspaceEntityDiff<T>): Side {
  return entry.status === "removed" ? "remote" : "local";
}

function mergeCollection<T extends { id: string }>(
  localItems: T[],
  remoteItems: T[],
  diffs: WorkspaceEntityDiff<T>[],
  prefix: string,
  choices: Record<string, Side>,
): T[] {
  const diffMap = new Map(diffs.map((item) => [item.id, item]));
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of [...localItems, ...remoteItems]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const entry = diffMap.get(item.id);
    if (!entry) {
      result.push(structuredClone(item));
      continue;
    }
    const side = choices[`${prefix}:${item.id}`] ?? defaultSide(entry);
    const chosen = side === "local" ? entry.local : entry.remote;
    if (chosen) {
      result.push(structuredClone(chosen));
    }
  }
  return result;
}

function episodeChangedFields(local?: Episode, remote?: Episode): string[] {
  if (!local || !remote) return [];
  const changed: string[] = [];
  if (local.title !== remote.title) changed.push("Title");
  if (local.status !== remote.status) changed.push("Stage");
  if (
    local.format !== remote.format ||
    local.durationSeconds !== remote.durationSeconds
  ) {
    changed.push("Format & runtime");
  }
  if (
    local.concept !== remote.concept ||
    local.hook !== remote.hook ||
    local.synopsis !== remote.synopsis
  ) {
    changed.push("Creative brief");
  }
  if (JSON.stringify(local.facts) !== JSON.stringify(remote.facts)) {
    changed.push("Facts");
  }
  if (JSON.stringify(local.beats) !== JSON.stringify(remote.beats)) {
    changed.push("Storyboard");
  }
  if (JSON.stringify(local.dreamina) !== JSON.stringify(remote.dreamina)) {
    changed.push("Flow & Veo prompts");
  }
  if (JSON.stringify(local.aiScenes) !== JSON.stringify(remote.aiScenes)) {
    changed.push("AI scenes & takes");
  }
  if (JSON.stringify(local.roughCut) !== JSON.stringify(remote.roughCut)) {
    changed.push("Rough cut & captions");
  }
  if (
    JSON.stringify(local.publishing) !== JSON.stringify(remote.publishing) ||
    JSON.stringify(local.metrics) !== JSON.stringify(remote.metrics)
  ) {
    changed.push("Publishing & metrics");
  }
  if (local.notes !== remote.notes) changed.push("Notes");
  return changed;
}

function statusBadgeLabel(
  status: WorkspaceEntityDiff<unknown>["status"],
): string {
  if (status === "added") return "Local only";
  if (status === "removed") return "Cloud / MCP only";
  return "Modified in both";
}

function formatSchemaIssues(
  issues: { path: PropertyKey[]; message: string }[],
  limit: number,
): string {
  return issues
    .map((issue) => `${issue.path.map(String).join(".")}: ${issue.message}`)
    .slice(0, limit)
    .join(" ");
}

function SideChoiceToggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: Side;
  onChange: (next: Side) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="segmented-control conflict-toggle"
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        className={value === "local" ? "active" : ""}
        aria-pressed={value === "local"}
        disabled={disabled}
        onClick={() => onChange("local")}
      >
        Keep Local
      </button>
      <button
        type="button"
        className={value === "remote" ? "active" : ""}
        aria-pressed={value === "remote"}
        disabled={disabled}
        onClick={() => onChange("remote")}
      >
        Use Cloud/MCP
      </button>
    </div>
  );
}

function ConflictSideShell({
  sideLabel,
  selected,
  empty,
  children,
}: {
  sideLabel: string;
  selected: boolean;
  empty: boolean;
  children?: ReactNode;
}) {
  const classes = [
    "conflict-side",
    empty ? "conflict-side-empty" : "",
    selected ? "conflict-side-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      <span className="eyebrow">{sideLabel}</span>
      {empty ? <p>Not present in this version.</p> : children}
    </div>
  );
}

function ConflictSectionCard({
  eyebrow,
  title,
  subtitle,
  toggleLabel,
  choice,
  onChoice,
  busy,
  localBody,
  remoteBody,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  toggleLabel: string;
  choice: Side;
  onChoice: (side: Side) => void;
  busy: boolean;
  localBody: ReactNode;
  remoteBody: ReactNode;
}) {
  return (
    <section className="conflict-item">
      <div className="conflict-item-head">
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h3>{title}</h3>
          {subtitle && <span className="field-hint">{subtitle}</span>}
        </div>
        <SideChoiceToggle
          label={toggleLabel}
          value={choice}
          onChange={onChoice}
          disabled={busy}
        />
      </div>
      <div className="conflict-grid">
        {localBody}
        {remoteBody}
      </div>
    </section>
  );
}

function EpisodeSideCard({
  sideLabel,
  selected,
  episode,
}: {
  sideLabel: string;
  selected: boolean;
  episode?: Episode;
}) {
  return (
    <ConflictSideShell sideLabel={sideLabel} selected={selected} empty={!episode}>
      {episode && (
        <>
          <strong>{episode.title}</strong>
          <p className="tabular-nums">
            {humanize(episode.status)} ·{" "}
            {videoFormatSettings[episode.format].label} ({episode.aspectRatio}) ·{" "}
            {formatDuration(episode.durationSeconds)}
          </p>
          <p className="tabular-nums">
            {episode.beats.length} beats · {episode.facts.length} facts ·{" "}
            {episode.aiScenes?.length ?? 0} AI scenes ·{" "}
            {episode.roughCut?.clips.length ?? 0} rough-cut clips
          </p>
          {episode.hook && (
            <p className="conflict-snippet">Hook: {episode.hook}</p>
          )}
          <small className="tabular-nums">
            Updated {new Date(episode.updatedAt).toLocaleString("en-US")}
          </small>
        </>
      )}
    </ConflictSideShell>
  );
}

function ResourceSideCard({
  sideLabel,
  selected,
  resource,
}: {
  sideLabel: string;
  selected: boolean;
  resource?: Resource;
}) {
  return (
    <ConflictSideShell
      sideLabel={sideLabel}
      selected={selected}
      empty={!resource}
    >
      {resource && (
        <>
          <strong>{resource.title}</strong>
          <p>
            {humanize(resource.kind)} · Bin:{" "}
            {humanize(getResourceBinCategory(resource))} · Scope:{" "}
            {humanize(getResourceFormatScope(resource))}
          </p>
          <p className="conflict-snippet">
            {resource.localRelativePath ||
              resource.storagePath ||
              resource.url ||
              resource.notes ||
              "Notes only"}
          </p>
          <small className="tabular-nums">
            Updated {new Date(resource.updatedAt).toLocaleString("en-US")}
          </small>
        </>
      )}
    </ConflictSideShell>
  );
}

function CharacterSideCard({
  sideLabel,
  selected,
  character,
}: {
  sideLabel: string;
  selected: boolean;
  character?: Character;
}) {
  return (
    <ConflictSideShell
      sideLabel={sideLabel}
      selected={selected}
      empty={!character}
    >
      {character && (
        <>
          <strong>{character.name}</strong>
          <p className="tabular-nums">
            {character.role || "No role"} · {character.resourceIds.length}{" "}
            references
          </p>
          {character.visualNotes && (
            <p className="conflict-snippet">{character.visualNotes}</p>
          )}
        </>
      )}
    </ConflictSideShell>
  );
}

function TemplateSideCard({
  sideLabel,
  selected,
  template,
}: {
  sideLabel: string;
  selected: boolean;
  template?: EpisodeTemplate;
}) {
  return (
    <ConflictSideShell
      sideLabel={sideLabel}
      selected={selected}
      empty={!template}
    >
      {template && (
        <>
          <strong>{template.name}</strong>
          <p className="tabular-nums">
            {videoFormatSettings[template.episode.format].label} ·{" "}
            {template.episode.beats.length} beats
          </p>
          {template.description && (
            <p className="conflict-snippet">{template.description}</p>
          )}
        </>
      )}
    </ConflictSideShell>
  );
}

const CHANNEL_FIELDS = [
  { key: "name", label: "Channel name" },
  { key: "tagline", label: "Tagline" },
  { key: "description", label: "Description" },
  { key: "audience", label: "Audience" },
  { key: "tone", label: "Tone" },
  { key: "youtubeUrl", label: "YouTube URL" },
  { key: "guidelines", label: "Guidelines" },
] as const;

export function ConflictMergeDialog({
  conflict,
  onClose,
  notify,
}: {
  conflict: ConflictState;
  onClose: () => void;
  notify: Notify;
}) {
  const { resolveConflict, isSaving } = useStudio();
  const diff = useMemo(
    () => computeWorkspaceDiff(conflict.local, conflict.remote),
    [conflict],
  );
  const [channelChoice, setChannelChoice] = useState<Side>("local");
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const setItemChoice = (prefix: string, id: string, side: Side) => {
    setError("");
    setChoices((prev) => ({ ...prev, [`${prefix}:${id}`]: side }));
  };

  const getItemChoice = <T,>(
    prefix: string,
    entry: WorkspaceEntityDiff<T>,
  ): Side => choices[`${prefix}:${entry.id}`] ?? defaultSide(entry);

  const mergedWorkspace = useMemo<Workspace>(() => {
    const schemaVersion = Math.max(
      conflict.local.schemaVersion,
      conflict.remote.schemaVersion,
    ) as 1 | 2;
    return {
      schemaVersion,
      channel: structuredClone(
        channelChoice === "local"
          ? conflict.local.channel
          : conflict.remote.channel,
      ),
      resources: mergeCollection(
        conflict.local.resources,
        conflict.remote.resources,
        diff.resources,
        "resources",
        choices,
      ),
      characters: mergeCollection(
        conflict.local.characters,
        conflict.remote.characters,
        diff.characters,
        "characters",
        choices,
      ),
      episodes: mergeCollection(
        conflict.local.episodes,
        conflict.remote.episodes,
        diff.episodes,
        "episodes",
        choices,
      ),
      templates: mergeCollection(
        conflict.local.templates,
        conflict.remote.templates,
        diff.templates,
        "templates",
        choices,
      ),
    };
  }, [channelChoice, choices, conflict, diff]);

  const mergedValidation = useMemo(
    () => workspaceSchema.safeParse(mergedWorkspace),
    [mergedWorkspace],
  );

  const busy = isSaving || submitting;

  const applyStrategy = async (
    target: Workspace,
    strategy: "use_merged" | "take_remote",
    successMessage: string,
  ) => {
    setError("");
    const parsed = workspaceSchema.safeParse(target);
    if (!parsed.success) {
      setError(formatSchemaIssues(parsed.error.issues, 4));
      return;
    }
    setSubmitting(true);
    try {
      await resolveConflict(parsed.data, strategy);
      notify(successMessage);
      onClose();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSubmitting(false);
    }
  };

  const selectAll = (side: Side) => {
    setError("");
    setChannelChoice(side);
    const next: Record<string, Side> = {};
    for (const item of diff.episodes) next[`episodes:${item.id}`] = side;
    for (const item of diff.resources) next[`resources:${item.id}`] = side;
    for (const item of diff.characters) next[`characters:${item.id}`] = side;
    for (const item of diff.templates) next[`templates:${item.id}`] = side;
    setChoices(next);
  };

  const changedChannelFields = CHANNEL_FIELDS.filter(
    ({ key }) => conflict.local.channel[key] !== conflict.remote.channel[key],
  );

  return (
    <Dialog
      title="Resolve workspace sync conflict"
      description={`Local edits from revision ${conflict.baseRevision} collided with cloud/MCP revision ${conflict.remoteRevision}. Both versions are preserved below.`}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="xl"
      busy={busy}
    >
      <div className="conflict-banner">
        <AlertTriangle size={18} aria-hidden="true" />
        <div>
          <strong className="tabular-nums">
            {diff.totalConflicts} conflicting section
            {diff.totalConflicts === 1 ? "" : "s"} detected
          </strong>
          <p>
            Choose Keep Local or Use Cloud/MCP per section, or apply one
            complete version below. Nothing is overwritten until you confirm.
          </p>
        </div>
        <div className="button-row">
          <Button
            variant="ghost"
            size="sm"
            isDisabled={busy}
            onPress={() => selectAll("local")}
          >
            Select all local
          </Button>
          <Button
            variant="ghost"
            size="sm"
            isDisabled={busy}
            onPress={() => selectAll("remote")}
          >
            Select all cloud
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onPress={() =>
              downloadJson(
                conflict.local,
                `videlity-local-conflict-backup-${new Date().toISOString().slice(0, 10)}.json`,
              )
            }
          >
            <Download size={14} aria-hidden="true" /> Backup local JSON
          </Button>
        </div>
      </div>

      {diff.totalConflicts === 0 && (
        <div className="info-callout">
          <Check size={17} aria-hidden="true" />
          <p>
            Your local and cloud documents currently match. Take the cloud
            revision to sync metadata cleanly.
          </p>
        </div>
      )}

      <div className="conflict-sections">
        {diff.channelChanged && (
          <ConflictSectionCard
            eyebrow="CHANNEL PROFILE"
            title={conflict.local.channel.name}
            toggleLabel="Channel profile choice"
            choice={channelChoice}
            onChoice={(side) => {
              setError("");
              setChannelChoice(side);
            }}
            busy={busy}
            localBody={
              <ConflictSideShell
                sideLabel="LOCAL VERSION"
                selected={channelChoice === "local"}
                empty={false}
              >
                {changedChannelFields.map(({ key, label }) => (
                  <p key={key}>
                    <strong>{label}:</strong>{" "}
                    {conflict.local.channel[key] || "—"}
                  </p>
                ))}
              </ConflictSideShell>
            }
            remoteBody={
              <ConflictSideShell
                sideLabel="CLOUD / MCP VERSION"
                selected={channelChoice === "remote"}
                empty={false}
              >
                {changedChannelFields.map(({ key, label }) => (
                  <p key={key}>
                    <strong>{label}:</strong>{" "}
                    {conflict.remote.channel[key] || "—"}
                  </p>
                ))}
              </ConflictSideShell>
            }
          />
        )}

        {diff.episodes.map((entry) => {
          const changed = episodeChangedFields(entry.local, entry.remote);
          const choice = getItemChoice("episodes", entry);
          return (
            <ConflictSectionCard
              key={entry.id}
              eyebrow={`EPISODE · ${statusBadgeLabel(entry.status)}`}
              title={entry.label}
              subtitle={
                changed.length > 0
                  ? `Changed: ${changed.join(", ")}`
                  : undefined
              }
              toggleLabel={`Conflict choice for episode ${entry.label}`}
              choice={choice}
              onChoice={(side) => setItemChoice("episodes", entry.id, side)}
              busy={busy}
              localBody={
                <EpisodeSideCard
                  sideLabel="LOCAL VERSION"
                  selected={choice === "local"}
                  episode={entry.local}
                />
              }
              remoteBody={
                <EpisodeSideCard
                  sideLabel="CLOUD / MCP VERSION"
                  selected={choice === "remote"}
                  episode={entry.remote}
                />
              }
            />
          );
        })}

        {diff.resources.map((entry) => {
          const choice = getItemChoice("resources", entry);
          return (
            <ConflictSectionCard
              key={entry.id}
              eyebrow={`RESOURCE · ${statusBadgeLabel(entry.status)}`}
              title={entry.label}
              toggleLabel={`Conflict choice for resource ${entry.label}`}
              choice={choice}
              onChoice={(side) => setItemChoice("resources", entry.id, side)}
              busy={busy}
              localBody={
                <ResourceSideCard
                  sideLabel="LOCAL VERSION"
                  selected={choice === "local"}
                  resource={entry.local}
                />
              }
              remoteBody={
                <ResourceSideCard
                  sideLabel="CLOUD / MCP VERSION"
                  selected={choice === "remote"}
                  resource={entry.remote}
                />
              }
            />
          );
        })}

        {diff.characters.map((entry) => {
          const choice = getItemChoice("characters", entry);
          return (
            <ConflictSectionCard
              key={entry.id}
              eyebrow={`CHARACTER · ${statusBadgeLabel(entry.status)}`}
              title={entry.label}
              toggleLabel={`Conflict choice for character ${entry.label}`}
              choice={choice}
              onChoice={(side) => setItemChoice("characters", entry.id, side)}
              busy={busy}
              localBody={
                <CharacterSideCard
                  sideLabel="LOCAL VERSION"
                  selected={choice === "local"}
                  character={entry.local}
                />
              }
              remoteBody={
                <CharacterSideCard
                  sideLabel="CLOUD / MCP VERSION"
                  selected={choice === "remote"}
                  character={entry.remote}
                />
              }
            />
          );
        })}

        {diff.templates.map((entry) => {
          const choice = getItemChoice("templates", entry);
          return (
            <ConflictSectionCard
              key={entry.id}
              eyebrow={`TEMPLATE · ${statusBadgeLabel(entry.status)}`}
              title={entry.label}
              toggleLabel={`Conflict choice for template ${entry.label}`}
              choice={choice}
              onChoice={(side) => setItemChoice("templates", entry.id, side)}
              busy={busy}
              localBody={
                <TemplateSideCard
                  sideLabel="LOCAL VERSION"
                  selected={choice === "local"}
                  template={entry.local}
                />
              }
              remoteBody={
                <TemplateSideCard
                  sideLabel="CLOUD / MCP VERSION"
                  selected={choice === "remote"}
                  template={entry.remote}
                />
              }
            />
          );
        })}
      </div>

      {!mergedValidation.success && (
        <ErrorMessage
          error={`Merged selection has a reference conflict: ${formatSchemaIssues(
            mergedValidation.error.issues,
            3,
          )} Adjust the linked resource/character choice above or use Keep all local / Take cloud version.`}
        />
      )}
      {error && <ErrorMessage error={error} />}

      <div className="dialog-actions conflict-actions">
        <Button variant="ghost" isDisabled={busy} onPress={onClose}>
          Resolve later
        </Button>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            void applyStrategy(
              conflict.remote,
              "take_remote",
              "Cloud workspace applied.",
            );
          }}
        >
          Take cloud version
        </Button>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            void applyStrategy(
              conflict.local,
              "use_merged",
              "Local workspace kept and synced to cloud.",
            );
          }}
        >
          Keep all local
        </Button>
        <Button
          className="accent-button"
          isDisabled={busy || !mergedValidation.success}
          onPress={() => {
            void applyStrategy(
              mergedWorkspace,
              "use_merged",
              "Merged workspace saved to cloud.",
            );
          }}
        >
          <GitMerge size={16} aria-hidden="true" />
          {submitting ? "Applying…" : "Apply merged workspace"}
        </Button>
      </div>
    </Dialog>
  );
}
