"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Film,
  Lightbulb,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  buildProductionBrief,
  createEpisode,
  episodeSchema,
  episodeStatuses,
  productionReadiness,
  videoFormats,
  videoFormatSettings,
  type Episode,
  type VideoFormat,
  type Workspace,
} from "@/lib/domain";
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  SectionHeading,
  SelectField,
  Status,
  copyText,
  downloadJson,
  errorText,
  formatDuration,
  humanize,
  type Notify,
} from "./ui";

export function Ideas({
  onNew,
  onOpen,
  notify,
}: {
  onNew: () => void;
  onOpen: (episode: Episode) => void;
  notify: Notify;
}) {
  const { workspace, updateWorkspace, runs, isSaving } = useStudio();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [topic, setTopic] = useState("all");
  const [format, setFormat] = useState("all");
  const episodes = [...workspace.episodes]
    .filter(
      (episode) =>
        (status === "all" || episode.status === status) &&
        (topic === "all" || episode.topic === topic) &&
        (format === "all" || episode.format === format) &&
        `${episode.title} ${episode.topic} ${episode.concept} ${episode.hook}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const duplicate = async (episode: Episode) => {
    const copy = createEpisode(`${episode.title} (copy)`, episode);
    try {
      await updateWorkspace({
        ...workspace,
        episodes: [copy, ...workspace.episodes],
      });
      onOpen(copy);
      notify("Episode duplicated.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };
  const remove = async (episode: Episode) => {
    if (
      runs.some(
        (run) =>
          run.episodeId === episode.id &&
          ["queued", "in_progress"].includes(run.status),
      )
    ) {
      notify(
        "Cancel the active production run before deleting this episode.",
        "error",
      );
      return;
    }
    if (
      !window.confirm(
        `Delete “${episode.title}”? This removes the episode, not its saved resources.`,
      )
    )
      return;
    try {
      await updateWorkspace({
        ...workspace,
        episodes: workspace.episodes.filter((item) => item.id !== episode.id),
      });
      notify("Episode deleted.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">THE NEXT GOOD STORY</span>
          <h1>
            Ideas in <em>motion.</em>
          </h1>
          <p>
            Collect the sparks. Shape the story. Make something worth watching.
          </p>
        </div>
        <Button className="accent-button" onPress={onNew}>
          <Plus size={17} /> New idea
        </Button>
      </div>
      <div className="filter-bar">
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Search episodes"
            placeholder="Search ideas, topics, and hooks…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <SelectField label="Status" value={status} onChange={setStatus}>
          <option value="all">All statuses</option>
          {episodeStatuses.map((value) => (
            <option key={value} value={value}>
              {humanize(value)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Topic" value={topic} onChange={setTopic}>
          <option value="all">All topics</option>
          {Array.from(new Set(workspace.episodes.map((item) => item.topic)))
            .filter(Boolean)
            .map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
        </SelectField>
        <SelectField label="Format" value={format} onChange={setFormat}>
          <option value="all">All formats</option>
          {videoFormats.map((value) => (
            <option key={value} value={value}>
              {videoFormatSettings[value].label}
            </option>
          ))}
        </SelectField>
        <span className="result-count">
          {episodes.length} episode{episodes.length === 1 ? "" : "s"}
        </span>
      </div>
      {episodes.length ? (
        <div className="episode-grid">
          {episodes.map((episode, index) => (
            <article className="episode-card" key={episode.id}>
              <button
                className={`episode-cover art-${index % 4}`}
                onClick={() => onOpen(episode)}
                aria-label={`Open ${episode.title}`}
              >
                <span className="cover-format">
                  {videoFormatSettings[episode.format].label} <i />{" "}
                  {formatDuration(episode.durationSeconds)} <i /> {episode.aspectRatio}
                </span>
                <span className="cover-glyph">
                  {["?", "✳", "↗", "!"][index % 4]}
                </span>
                <span className="cover-topic">
                  {episode.topic || "A new idea"}
                </span>
                <span className="cover-lines" />
              </button>
              <div className="episode-card-body">
                <Status value={episode.status} />
                <button
                  className="episode-title"
                  onClick={() => onOpen(episode)}
                >
                  <h3>{episode.title}</h3>
                </button>
                <p>
                  {episode.hook ||
                    episode.concept ||
                    "Every great story starts with a little curiosity. Add your hook and see where it goes."}
                </p>
                <div className="episode-card-foot">
                  <div className="mini-cast">
                    {workspace.characters
                      .filter((character) =>
                        episode.characterIds.includes(character.id),
                      )
                      .map((character) => (
                        <span
                          key={character.id}
                          title={character.name}
                          style={{
                            background: `${character.color}20`,
                            color: character.color,
                          }}
                        >
                          {character.name[0]}
                        </span>
                      ))}
                    {!episode.characterIds.length && (
                      <span className="no-cast">Cast to be decided</span>
                    )}
                  </div>
                  <div className="row-actions">
                    <Button
                      isIconOnly
                      variant="ghost"
                      size="sm"
                      aria-label={`Duplicate ${episode.title}`}
                      isDisabled={isSaving}
                      onPress={() => {
                        void duplicate(episode);
                      }}
                    >
                      <Copy size={15} />
                    </Button>
                    <Button
                      isIconOnly
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${episode.title}`}
                      isDisabled={isSaving}
                      onPress={() => {
                        void remove(episode);
                      }}
                    >
                      <Trash2 size={15} />
                    </Button>
                    <Button
                      isIconOnly
                      variant="ghost"
                      size="sm"
                      aria-label={`Edit ${episode.title}`}
                      onPress={() => onOpen(episode)}
                    >
                      <ArrowRight size={16} />
                    </Button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            query || status !== "all" || topic !== "all" || format !== "all"
              ? "No ideas match just yet"
              : "A blank page. So much possibility."
          }
          description={
            query || status !== "all" || topic !== "all" || format !== "all"
              ? "Try another search or loosen your filters."
              : "Start with a strange question or a fact you can’t stop thinking about."
          }
          action={
            <Button variant="secondary" onPress={onNew}>
              <Plus size={16} /> Add an idea
            </Button>
          }
        />
      )}
    </>
  );
}

export function EpisodeEditor({
  episode,
  onClose,
  onDirtyChange,
  notify,
  onProduction,
}: {
  episode: Episode;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
  notify: Notify;
  onProduction: () => void;
}) {
  const { workspace, updateWorkspace, queueRun, isSaving, runs, mode } =
    useStudio();
  const [draft, setDraft] = useState<Episode>(() => structuredClone(episode));
  const [source, setSource] = useState(episode);
  const [dirty, setDirty] = useState(false);
  const editVersion = useRef(0);
  const [tab, setTab] = useState("brief");
  const [error, setError] = useState("");
  const [briefOpen, setBriefOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [queuing, setQueuing] = useState(false);
  // Refresh pristine content without remounting the editor or resetting its tab.
  // A changed server prop must never replace an unsaved local draft.
  if (episode !== source) {
    setSource(episode);
    if (!dirty) setDraft(structuredClone(episode));
  }
  const set = (patch: Partial<Episode>) => {
    editVersion.current += 1;
    setDraft((value) => ({ ...value, ...patch }));
    setDirty(true);
    onDirtyChange(true);
    setError("");
  };
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const settings = videoFormatSettings[draft.format];
  const validation = episodeSchema.safeParse(draft);
  const validationIssues = validation.success
    ? []
    : validation.error.issues.map(
        (issue) => `${issue.path.join(" → ")}: ${issue.message}`,
      );
  const issues = [...productionReadiness(draft, workspace), ...validationIssues];
  const invalidDuration =
    !Number.isInteger(draft.durationSeconds) ||
    draft.durationSeconds < settings.minDuration ||
    draft.durationSeconds > settings.maxDuration;
  const timingIssues = validation.success
    ? []
    : validation.error.issues
        .filter((issue) => ["beats", "durationSeconds"].includes(String(issue.path[0])))
        .map((issue) => `${issue.path.join(" → ")}: ${issue.message}`);
  const coveredSeconds = draft.beats.reduce(
    (total, beat) => total + Math.max(0, beat.end - beat.start),
    0,
  );
  const activeRun = runs.find(
    (run) =>
      run.episodeId === episode.id &&
      ["queued", "in_progress"].includes(run.status),
  );
  const save = async () => {
    const submittedVersion = editVersion.current;
    const parsed = episodeSchema.safeParse({
      ...draft,
      updatedAt: new Date().toISOString(),
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues
          .map((issue) => `${issue.path.join(" → ")}: ${issue.message}`)
          .join(" "),
      );
      return false;
    }
    try {
      await updateWorkspace({
        ...workspace,
        episodes: workspace.episodes.map((item) =>
          item.id === episode.id ? parsed.data : item,
        ),
      });
      const hasNewerEdits = editVersion.current !== submittedVersion;
      if (!hasNewerEdits) {
        setDraft(parsed.data);
        setDirty(false);
        onDirtyChange(false);
      }
      setError("");
      notify(hasNewerEdits
        ? "Earlier changes saved. Your newer edits are still unsaved."
        : "Episode saved.");
      return !hasNewerEdits;
    } catch (error) {
      setError(errorText(error));
      return false;
    }
  };
  const queue = async () => {
    setQueuing(true);
    try {
      if (dirty && !(await save())) return;
      const queuedVersion = editVersion.current;
      await queueRun(episode.id);
      notify(
        mode === "demo"
          ? "Demo run queued locally. Connect your cloud workspace for real companion execution."
          : "Production brief queued. Open your ChatGPT session and use the Videlity companion.",
      );
      if (editVersion.current === queuedVersion) onProduction();
      else notify("The saved brief was queued. Your newer edits remain unsaved in this editor.");
    } catch (error) {
      setError(errorText(error));
    } finally {
      setQueuing(false);
    }
  };
  const toggleId = (key: "characterIds" | "resourceIds", id: string) =>
    set({
      [key]: draft[key].includes(id)
        ? draft[key].filter((value) => value !== id)
        : [...draft[key], id],
    });
  const updateScene = (
    id: string,
    patch: { label?: string; prompt?: string },
  ) =>
    set({
      dreamina: {
        ...draft.dreamina,
        segments: draft.dreamina.segments.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      },
    });
  const addScene = () =>
    set({
      dreamina: {
        ...draft.dreamina,
        segments: [
          ...draft.dreamina.segments,
          {
            id: crypto.randomUUID(),
            label: `Scene ${draft.dreamina.segments.length + 1}`,
            prompt: "",
          },
        ],
      },
    });
  const removeScene = (id: string) => {
    const segment = draft.dreamina.segments.find((item) => item.id === id);
    if (!segment) return;
    if (
      (segment.prompt.trim() || segment.label.trim()) &&
      !window.confirm(`Remove “${segment.label || "this scene"}” and its prompt?`)
    )
      return;
    set({
      dreamina: {
        ...draft.dreamina,
        segments: draft.dreamina.segments.filter((item) => item.id !== id),
      },
    });
  };
  const timelinePercent = (seconds: number) =>
    Math.max(
      0,
      Math.min(100, (seconds / Math.max(1, draft.durationSeconds)) * 100),
    );
  return (
    <>
      <button className="back-link" onClick={onClose}>
        <ArrowLeft size={15} /> All ideas
      </button>
      <div className="page-heading episode-editor-heading">
        <div>
          <span className="eyebrow">
            EPISODE STUDIO <span className="eyebrow-divider">/</span>{" "}
            {settings.label} · {draft.aspectRatio} · {formatDuration(draft.durationSeconds)}
          </span>
          <h1>{draft.title}</h1>
          <div className="editor-subtitle">
            <Status value={draft.status} />
            <span className={dirty ? "unsaved" : "muted"}>
              {dirty ? "● Unsaved changes" : "All changes saved"}
            </span>
          </div>
        </div>
        <div className="button-row">
          <Button variant="secondary" onPress={() => setBriefOpen(true)}>
            <ExternalLink size={16} /> ChatGPT handoff
          </Button>
          <Button
            className="accent-button"
            onPress={() => {
              void save();
            }}
            isDisabled={isSaving || !dirty}
          >
            <Save size={16} />
            {isSaving ? "Saving…" : "Save episode"}
          </Button>
        </div>
      </div>
      {error && <ErrorMessage error={error} />}
      <div className="editor-layout">
        <div className="editor-main">
          <div
            className="editor-tabs"
            role="tablist"
            aria-label="Episode sections"
          >
            {[
              { id: "brief", label: "Creative brief", icon: Lightbulb },
              { id: "storyboard", label: "Storyboard", icon: Film },
              { id: "dreamina", label: "Dreamina prompts", icon: Sparkles },
              { id: "publishing", label: "Publishing", icon: FileCheck2 },
            ].map((item) => (
              <button
                id={`tab-${item.id}`}
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`panel-${item.id}`}
                className={tab === item.id ? "active" : ""}
                key={item.id}
                onClick={() => setTab(item.id)}
                onKeyDown={(event) => {
                  const ids = ["brief", "storyboard", "dreamina", "publishing"];
                  const index = ids.indexOf(tab);
                  if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    const next =
                      ids[(index + (event.key === "ArrowRight" ? 1 : 3)) % 4];
                    setTab(next);
                    document.getElementById(`tab-${next}`)?.focus();
                  }
                }}
                tabIndex={tab === item.id ? 0 : -1}
              >
                <item.icon size={16} />
                {item.label}
              </button>
            ))}
          </div>
          <div
            className="editor-panel"
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
          >
            {tab === "brief" && (
              <>
                <SectionHeading
                  title="The spark & the story"
                  description="One clear concept. A hook that makes people stay. An ending they won’t see coming."
                />
                <div className="form-grid">
                  <Field
                    label="Episode title"
                    value={draft.title}
                    onChange={(title) => set({ title })}
                    maxLength={200}
                  />
                  <Field
                    label="Topic"
                    value={draft.topic}
                    onChange={(topic) => set({ topic })}
                    placeholder="Science, history, technology…"
                  />
                  <SelectField
                    label="Video format"
                    value={draft.format}
                    onChange={(value) => {
                      const format = value as VideoFormat;
                      set({ format, aspectRatio: videoFormatSettings[format].aspectRatio });
                    }}
                  >
                    {videoFormats.map((value) => (
                      <option key={value} value={value}>
                        {videoFormatSettings[value].label} · {videoFormatSettings[value].aspectRatio}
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
                    onChange={(value) =>
                      set({ durationSeconds: Number(value) })
                    }
                    hint={`${formatDuration(draft.durationSeconds)} runtime · ${settings.minDuration}–${settings.maxDuration.toLocaleString("en-US")} seconds`}
                    aria-invalid={invalidDuration}
                  />
                  <SelectField
                    label="Stage"
                    value={draft.status}
                    onChange={(status) =>
                      set({ status: status as Episode["status"] })
                    }
                  >
                    {episodeStatuses.map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className={`format-notice ${invalidDuration ? "needs-attention" : ""}`} role="status">
                  <strong>{settings.label} · {draft.aspectRatio}</strong>
                  <p>
                    Changing format keeps your runtime, storyboard, both Short prompts,
                    and long-form scene prompts. Nothing is automatically shortened or rewritten.
                    {invalidDuration && ` Set a whole-second duration between ${settings.minDuration} and ${settings.maxDuration.toLocaleString("en-US")} seconds for this format, and adjust any beats that no longer fit, before saving.`}
                  </p>
                </div>
                <Field
                  label="Core concept"
                  multiline
                  value={draft.concept}
                  onChange={(concept) => set({ concept })}
                  placeholder="What’s the central idea this video explores?"
                />
                <Field
                  label="Opening hook"
                  multiline
                  value={draft.hook}
                  onChange={(hook) => set({ hook })}
                  placeholder="The first second should make someone curious."
                />
                <Field
                  label="Story & unexpected twist"
                  multiline
                  value={draft.synopsis}
                  onChange={(synopsis) => set({ synopsis })}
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
                          draft.characterIds.includes(character.id)
                            ? "selected"
                            : ""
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
                          set({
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
                      No claims yet. Add an educational fact and its source
                      before production.
                    </p>
                  )}
                  {draft.facts.map((fact, index) => (
                    <div className="fact-card" key={fact.id}>
                      <div className="subsection-heading">
                        <span className="eyebrow">
                          FACT {String(index + 1).padStart(2, "0")}
                        </span>
                        <Button
                          isIconOnly
                          variant="ghost"
                          size="sm"
                          aria-label={`Remove fact ${index + 1}`}
                          onPress={() =>
                            set({
                              facts: draft.facts.filter(
                                (item) => item.id !== fact.id,
                              ),
                            })
                          }
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                      <Field
                        label={`Claim ${index + 1}`}
                        multiline
                        value={fact.claim}
                        onChange={(claim) =>
                          set({
                            facts: draft.facts.map((item) =>
                              item.id === fact.id ? { ...item, claim } : item,
                            ),
                          })
                        }
                      />
                      <Field
                        label={`Source URL ${index + 1}`}
                        type="url"
                        value={fact.sourceUrl}
                        onChange={(sourceUrl) =>
                          set({
                            facts: draft.facts.map((item) =>
                              item.id === fact.id
                                ? { ...item, sourceUrl }
                                : item,
                            ),
                          })
                        }
                        placeholder="https://…"
                      />
                      <Field
                        label={`Fact-check notes ${index + 1}`}
                        value={fact.notes}
                        onChange={(notes) =>
                          set({
                            facts: draft.facts.map((item) =>
                              item.id === fact.id ? { ...item, notes } : item,
                            ),
                          })
                        }
                      />
                      <Checkbox
                        label="I checked this claim against the linked source"
                        checked={fact.verified}
                        onChange={(verified) =>
                          set({
                            facts: draft.facts.map((item) =>
                              item.id === fact.id
                                ? { ...item, verified }
                                : item,
                            ),
                          })
                        }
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
                      Add resources in the Resource library, then link them
                      here.
                    </p>
                  )}
                </div>
                <Field
                  label="Creator notes"
                  multiline
                  value={draft.notes}
                  onChange={(notes) => set({ notes })}
                />
              </>
            )}
            {tab === "storyboard" && (
              <>
                <SectionHeading
                  title="Give the idea a rhythm."
                  description="Write what we see, what we hear, and exactly when it happens."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      isDisabled={draft.beats.length >= 200}
                      onPress={() => {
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
                        set({
                          beats: [
                            ...draft.beats,
                            {
                              id: crypto.randomUUID(),
                              label: "New beat",
                              start,
                              end: Math.min(start + (draft.format === "short" ? 3 : 30), draft.durationSeconds),
                              visual: "",
                              dialogue: "",
                              audio: "",
                            },
                          ],
                        });
                      }}
                    >
                      <Plus size={15} /> Add beat
                    </Button>
                  }
                />
                <div className="timing-summary" role="status">
                  <strong>Target {formatDuration(draft.durationSeconds)}</strong>
                  <span>{draft.beats.length}/200 beats · Beat durations total {formatDuration(coveredSeconds)}</span>
                  {timingIssues.length > 0 && (
                    <ul>
                      {timingIssues.map((issue, index) => <li key={`${index}-${issue}`}>{issue}</li>)}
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
                        background: [
                          "#f1815d",
                          "#af9ae4",
                          "#86bbaa",
                          "#d6b471",
                          "#ce8caa",
                          "#7f9baa",
                        ][index % 6],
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
                          onChange={(label) =>
                            set({
                              beats: draft.beats.map((item) =>
                                item.id === beat.id ? { ...item, label } : item,
                              ),
                            })
                          }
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
                            set({
                              beats: draft.beats.map((item) =>
                                item.id === beat.id
                                  ? { ...item, start: Number(value) }
                                  : item,
                              ),
                            })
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
                            set({
                              beats: draft.beats.map((item) =>
                                item.id === beat.id
                                  ? { ...item, end: Number(value) }
                                  : item,
                              ),
                            })
                          }
                        />
                        <Button
                          isIconOnly
                          variant="ghost"
                          aria-label={`Remove ${beat.label} beat`}
                          onPress={() =>
                            set({
                              beats: draft.beats.filter(
                                (item) => item.id !== beat.id,
                              ),
                            })
                          }
                        >
                          <Trash2 size={16} />
                        </Button>
                      </div>
                      <Field
                        label={`Visual action · ${beat.label}`}
                        multiline
                        value={beat.visual}
                        onChange={(visual) =>
                          set({
                            beats: draft.beats.map((item) =>
                              item.id === beat.id ? { ...item, visual } : item,
                            ),
                          })
                        }
                        placeholder="Camera, action, expressions, and visual continuity…"
                      />
                      <div className="form-grid">
                        <Field
                          label={`Dialogue · ${beat.label}`}
                          multiline
                          value={beat.dialogue}
                          onChange={(dialogue) =>
                            set({
                              beats: draft.beats.map((item) =>
                                item.id === beat.id
                                  ? { ...item, dialogue }
                                  : item,
                              ),
                            })
                          }
                        />
                        <Field
                          label={`Audio · ${beat.label}`}
                          multiline
                          value={beat.audio}
                          onChange={(audio) =>
                            set({
                              beats: draft.beats.map((item) =>
                                item.id === beat.id ? { ...item, audio } : item,
                              ),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="form-section">
                  <SectionHeading
                    title="Assembly checklist"
                    description="The little things make the final cut feel right."
                  />
                  {draft.checklist.map((item) => (
                    <Checkbox
                      key={item.id}
                      label={item.label}
                      checked={item.done}
                      onChange={(done) =>
                        set({
                          checklist: draft.checklist.map((entry) =>
                            entry.id === item.id ? { ...entry, done } : entry,
                          ),
                        })
                      }
                    />
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() =>
                      set({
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
                        onChange={(label) =>
                          set({
                            checklist: draft.checklist.map((entry) =>
                              entry.id === item.id
                                ? { ...entry, label }
                                : entry,
                            ),
                          })
                        }
                      />
                      <Button
                        variant="ghost"
                        isIconOnly
                        aria-label={`Remove checklist item ${index + 1}`}
                        onPress={() =>
                          set({
                            checklist: draft.checklist.filter(
                              (entry) => entry.id !== item.id,
                            ),
                          })
                        }
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {tab === "dreamina" && (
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
                    These prompts are saved in Videlity. Generation runs
                    through Dreamina in your separately authorized ChatGPT
                    session. Your existing Dreamina access and credits apply
                    there.
                  </p>
                </div>
                {draft.format === "short" ? (
                  <ShortPrompts
                    dreamina={draft.dreamina}
                    onChange={(dreamina) => set({ dreamina })}
                    notify={notify}
                  />
                ) : (
                  <details className="retained-prompts">
                    <summary>
                      Preserved Short prompts · not used for long-form readiness
                    </summary>
                    <ShortPrompts
                      dreamina={draft.dreamina}
                      onChange={(dreamina) => set({ dreamina })}
                      notify={notify}
                    />
                  </details>
                )}
                {(draft.format === "long_form" ||
                  draft.dreamina.segments.length > 0) && (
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
                          onPress={addScene}
                        >
                          <Plus size={15} /> Add scene prompt
                        </Button>
                      }
                    />
                    {!draft.dreamina.segments.length && (
                      <p className="inline-empty">
                        No scene prompts yet. Break your story into shots that
                        can be produced and assembled in your external workflow.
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
                            SCENE {String(index + 1).padStart(2, "0")}
                          </span>
                          <Button
                            variant="ghost"
                            isIconOnly
                            size="sm"
                            aria-label={`Remove scene prompt ${index + 1}`}
                            onPress={() => removeScene(segment.id)}
                          >
                            <Trash2 size={16} />
                          </Button>
                        </div>
                        <Field
                          label={`Scene ${index + 1} label`}
                          value={segment.label}
                          maxLength={100}
                          onChange={(label) =>
                            updateScene(segment.id, { label })
                          }
                        />
                        <Field
                          label={`Scene ${index + 1} prompt`}
                          multiline
                          value={segment.prompt}
                          maxLength={30000}
                          placeholder="Describe the scene, target clip length, 16:9 composition, references, camera, dialogue, and how it connects to the next shot."
                          onChange={(prompt) =>
                            updateScene(segment.id, { prompt })
                          }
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
                      {draft.dreamina.segments.length}/200 scene prompts. A scene
                      prompt is a production plan, not a claim that Dreamina
                      generates a full-length video in one pass.
                    </p>
                  </div>
                )}
                <Field
                  label="Negative prompt & continuity constraints"
                  multiline
                  value={draft.dreamina.negativePrompt}
                  onChange={(negativePrompt) =>
                    set({ dreamina: { ...draft.dreamina, negativePrompt } })
                  }
                  placeholder="No extra limbs, changing character design, random subtitles, watermarks…"
                />
                <p className="field-hint">
                  {draft.format === "short"
                    ? "The two planned clips total 20 seconds. Reconcile them with your storyboard, trims, and outro; the app does not automatically account for the difference."
                    : "Reconcile scene coverage, narration, transitions, and outro against the full storyboard. Assemble and review the final video in your existing editing workflow."}
                </p>
              </>
            )}
            {tab === "publishing" && (
              <>
                <SectionHeading
                  title="Give it a good send-off."
                  description="Prepare your metadata here. Publishing stays under your control."
                />
                <Field
                  label="YouTube title"
                  value={draft.publishing.title}
                  onChange={(title) =>
                    set({ publishing: { ...draft.publishing, title } })
                  }
                />
                <Field
                  label="Description"
                  multiline
                  value={draft.publishing.description}
                  onChange={(description) =>
                    set({ publishing: { ...draft.publishing, description } })
                  }
                />
                <Field
                  label="Hashtags"
                  value={draft.publishing.hashtags.join(" ")}
                  onChange={(value) =>
                    set({
                      publishing: {
                        ...draft.publishing,
                        hashtags: value.split(/\s+/).filter(Boolean),
                      },
                    })
                  }
                  placeholder={draft.format === "short" ? "#OopsProtocol #Science #Shorts" : "#OopsProtocol #Science"}
                />
                <div className="form-grid">
                  <Field
                    label="Planned publish date"
                    type="datetime-local"
                    value={draft.publishing.scheduledAt}
                    onChange={(scheduledAt) =>
                      set({ publishing: { ...draft.publishing, scheduledAt } })
                    }
                  />
                  <Field
                    label="Published video URL"
                    type="url"
                    value={draft.publishing.publishedUrl}
                    onChange={(publishedUrl) =>
                      set({ publishing: { ...draft.publishing, publishedUrl } })
                    }
                    placeholder={draft.format === "short" ? "https://youtube.com/shorts/…" : "https://www.youtube.com/watch?v=…"}
                  />
                </div>
                <div className="info-callout">
                  <FileCheck2 size={18} />
                  <p>
                    This records your publishing plan. It does not schedule or
                    upload to YouTube. Add the real video URL after you publish.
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
                      onChange={(value) =>
                        set({
                          metrics: { ...draft.metrics, views: Number(value) },
                        })
                      }
                    />
                    <Field
                      label="Likes"
                      type="number"
                      min={0}
                      value={draft.metrics.likes}
                      onChange={(value) =>
                        set({
                          metrics: { ...draft.metrics, likes: Number(value) },
                        })
                      }
                    />
                    <Field
                      label="Retention (%)"
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={draft.metrics.retention}
                      onChange={(value) =>
                        set({
                          metrics: {
                            ...draft.metrics,
                            retention: Number(value),
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
        <aside className="editor-aside">
          <section className="readiness-card">
            <div className="readiness-head">
              <span className="toolkit-icon orange">
                <Clapperboard size={22} />
              </span>
              <span className="eyebrow">PRODUCTION CHECK</span>
            </div>
            <h3>
              {issues.length
                ? "A few pieces to put in place."
                : "Ready when you are."}
            </h3>
            <p>
              {issues.length
                ? "Give your companion everything it needs for a consistent result."
                : "The brief has the essentials. You’re in charge of the final go-ahead."}
            </p>
            <p className="readiness-count">{issues.length ? `${issues.length} items to review` : settings.label}</p>
            {issues.length ? (
              <ul>
                {issues.map((issue, index) => (
                  <li key={`${index}-${issue}`}>
                    <span />
                    {issue}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="readiness-done">
                <CheckCircle2 size={17} /> All essentials covered
              </div>
            )}
            <Button
              className="accent-button"
              fullWidth
              isDisabled={
                issues.length > 0 || Boolean(activeRun) || queuing || isSaving
              }
              onPress={() => {
                void queue();
              }}
            >
              <Clapperboard size={16} />
              {activeRun
                ? "Already in production"
                : queuing
                  ? "Queuing…"
                  : "Queue production"}
            </Button>
            <span className="field-hint">
              Queues a saved brief. Your ChatGPT companion performs the work in
              its own session.
            </span>
          </section>
          <section className="aside-note">
            <Sparkles size={19} />
            <h3>Still finding the story?</h3>
            <p>
              Take this work in progress into ChatGPT. Brainstorm before you
              commit to production.
            </p>
            <button className="text-link" onClick={() => setBriefOpen(true)}>
              Preview handoff <ArrowRight size={14} />
            </button>
          </section>
          <div className="aside-actions">
            <Button
              variant="ghost"
              fullWidth
              onPress={() => setTemplateOpen(true)}
            >
              <Copy size={15} /> Save as template
            </Button>
            <Button
              variant="ghost"
              fullWidth
              onPress={() =>
                downloadJson(
                  draft,
                  `${draft.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "episode"}.json`,
                )
              }
            >
              <Download size={15} /> Export episode JSON
            </Button>
          </div>
        </aside>
      </div>
      {briefOpen && (
        <BriefDialog
          episode={draft}
          workspace={workspace}
          dirty={dirty}
          notify={notify}
          onClose={() => setBriefOpen(false)}
        />
      )}
      {templateOpen && (
        <SaveTemplateDialog
          episode={draft}
          notify={notify}
          onClose={() => setTemplateOpen(false)}
        />
      )}
    </>
  );
}

function ShortPrompts({
  dreamina,
  onChange,
  notify,
}: {
  dreamina: Episode["dreamina"];
  onChange: (dreamina: Episode["dreamina"]) => void;
  notify: Notify;
}) {
  return (
    <>
      <div className="prompt-section">
        <span className="prompt-part">PART 01 <i /> 10 SECONDS</span>
        <Field
          label="Dreamina Part 1 prompt"
          multiline
          value={dreamina.part1}
          onChange={(part1) => onChange({ ...dreamina, part1 })}
          placeholder="Establish characters, setting, hook, and action. Specify 9:16 framing, approved reference images, camera movement, and the exact last frame."
        />
        <Button variant="ghost" size="sm" onPress={() => { void copyText(dreamina.part1, notify); }}>
          <Copy size={14} /> Copy Part 1
        </Button>
      </div>
      <div className="prompt-section">
        <span className="prompt-part">PART 02 <i /> 10 SECONDS</span>
        <Field
          label="Dreamina Part 2 prompt"
          multiline
          value={dreamina.part2}
          onChange={(part2) => onChange({ ...dreamina, part2 })}
          placeholder="Continue from Part 1’s final frame. Preserve characters, voice, lighting, props, and camera logic. Deliver the reveal and twist."
        />
        <Button variant="ghost" size="sm" onPress={() => { void copyText(dreamina.part2, notify); }}>
          <Copy size={14} /> Copy Part 2
        </Button>
      </div>
    </>
  );
}

function BriefDialog({
  episode,
  workspace,
  dirty,
  notify,
  onClose,
}: {
  episode: Episode;
  workspace: Workspace;
  dirty: boolean;
  notify: Notify;
  onClose: () => void;
}) {
  const brief = buildProductionBrief(episode, workspace);
  const prompt = `Use my Videlity companion to work on episode ${episode.id}. First read the episode and channel resources. Help me refine the idea, verify the facts, and prepare detailed execution. Use Dreamina only through my separately authorized session and ask before spending credits. Report progress and return real outputs to Videlity.\n\n${brief}`;
  return (
    <Dialog
      title="Take the story to ChatGPT."
      description="Use your own ChatGPT Plus session, with the context you choose to share."
      onClose={onClose}
      wide
    >
      {dirty && (
        <div className="info-callout">
          <Save size={17} />
          <p>
            This preview includes unsaved edits. Save the episode before asking
            the companion to fetch it.
          </p>
        </div>
      )}
      <div className="handoff-steps">
        <div>
          <span>1</span>
          <p>Connect the Videlity companion from Channel & settings.</p>
        </div>
        <div>
          <span>2</span>
          <p>Copy this brief, open ChatGPT, and select your companion.</p>
        </div>
        <div>
          <span>3</span>
          <p>
            Brainstorm or produce with Dreamina there. Ask the companion to
            report the result here.
          </p>
        </div>
      </div>
      <textarea
        className="brief-preview"
        aria-label="ChatGPT production handoff"
        readOnly
        value={prompt}
        rows={14}
      />
      <div className="dialog-actions">
        <Button
          variant="secondary"
          onPress={() => {
            void copyText(prompt, notify);
          }}
        >
          <Copy size={16} /> Copy complete handoff
        </Button>
        <a
          className="button accent-button"
          href="https://chatgpt.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open ChatGPT <ExternalLink size={16} />
        </a>
      </div>
      <p className="field-hint">
        ChatGPT and Dreamina keep their own sign-in sessions. Videlity does
        not receive their passwords, cookies, or browser session.
      </p>
    </Dialog>
  );
}

function SaveTemplateDialog({
  episode,
  notify,
  onClose,
}: {
  episode: Episode;
  notify: Notify;
  onClose: () => void;
}) {
  const { workspace, updateWorkspace, isSaving } = useStudio();
  const [name, setName] = useState(`${episode.title} template`);
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  return (
    <Dialog
      title="Bottle the good formula."
      description="Keep this episode’s structure, prompts, and creative direction for the next idea."
      onClose={onClose}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = episodeSchema.safeParse(episode);
          if (!parsed.success) {
            setError("Save a valid episode before creating its template.");
            return;
          }
          void updateWorkspace({
            ...workspace,
            templates: [
              {
                id: crypto.randomUUID(),
                name: name.trim(),
                description,
                episode: parsed.data,
              },
              ...workspace.templates,
            ],
          })
            .then(() => {
              notify("Template saved.");
              onClose();
            })
            .catch((error) => setError(errorText(error)));
        }}
      >
        <Field
          label="Template name"
          value={name}
          onChange={setName}
          required
          maxLength={100}
        />
        <Field
          label="Description"
          value={description}
          onChange={setDescription}
          maxLength={500}
        />
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" className="accent-button" isDisabled={isSaving}>
            Save template
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
