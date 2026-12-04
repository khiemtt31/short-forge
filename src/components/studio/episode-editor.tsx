"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Film,
  Lightbulb,
  Save,
  Scissors,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  episodeSchema,
  productionReadiness,
  videoFormatSettings,
  type Episode,
} from "@/lib/domain";
import { EpisodeBriefTab, EpisodePublishingTab } from "./episode-brief-tab";
import { BriefDialog, SaveTemplateDialog } from "./episode-dialogs";
import { EpisodePromptsTab } from "./episode-prompts-tab";
import { EpisodeStoryboardTab } from "./episode-storyboard-tab";
import { replaceItemById, safeSlug } from "./list-utils";
import { RoughCutEditor } from "./rough-cut";
import {
  Button,
  ErrorMessage,
  Status,
  downloadJson,
  errorText,
  formatDuration,
  type Notify,
} from "./ui";

const EDITOR_TABS = [
  { id: "brief", label: "Creative brief", icon: Lightbulb },
  { id: "storyboard", label: "Storyboard", icon: Film },
  { id: "dreamina", label: "Dreamina prompts", icon: Sparkles },
  { id: "roughcut", label: "Rough cut & CapCut", icon: Scissors },
  { id: "publishing", label: "Publishing", icon: FileCheck2 },
] as const;

type EditorTabId = (typeof EDITOR_TABS)[number]["id"];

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
  const {
    workspace,
    updateWorkspace,
    queueRun,
    isSaving,
    runs,
    conflictVersion = 0,
  } = useStudio();
  const [draft, setDraft] = useState<Episode>(() => structuredClone(episode));
  const [source, setSource] = useState(episode);
  const [resolvedSync, setResolvedSync] = useState(conflictVersion);
  const notifiedSyncRef = useRef(conflictVersion);
  const [dirty, setDirty] = useState(false);
  const editVersion = useRef(0);
  const [tab, setTab] = useState<EditorTabId>("brief");
  const [error, setError] = useState("");
  const [briefOpen, setBriefOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [queuing, setQueuing] = useState(false);

  // Refresh pristine content without remounting the editor or resetting its tab.
  // A changed server prop must never replace an unsaved local draft unless a
  // conflict resolution explicitly replaced the workspace.
  if (conflictVersion !== resolvedSync) {
    setResolvedSync(conflictVersion);
    setSource(episode);
    setDraft(structuredClone(episode));
    setDirty(false);
    setError("");
  } else if (episode !== source) {
    setSource(episode);
    if (!dirty) setDraft(structuredClone(episode));
  }

  useEffect(() => {
    if (conflictVersion > 0 && notifiedSyncRef.current !== conflictVersion) {
      notifiedSyncRef.current = conflictVersion;
      onDirtyChange(false);
    }
  }, [conflictVersion, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<Episode>) => {
    editVersion.current += 1;
    setDraft((value) => ({ ...value, ...patch }));
    setDirty(true);
    onDirtyChange(true);
    setError("");
  };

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
        .filter((issue) =>
          ["beats", "durationSeconds"].includes(String(issue.path[0])),
        )
        .map((issue) => `${issue.path.join(" → ")}: ${issue.message}`);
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
        episodes: replaceItemById(workspace.episodes, parsed.data),
      });
      const hasNewerEdits = editVersion.current !== submittedVersion;
      if (!hasNewerEdits) {
        setDraft(parsed.data);
        setDirty(false);
        onDirtyChange(false);
      }
      setError("");
      notify(
        hasNewerEdits
          ? "Earlier changes saved. Your newer edits are still unsaved."
          : "Episode saved.",
      );
      return !hasNewerEdits;
    } catch (cause) {
      setError(errorText(cause));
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
        "Production brief queued. Open your ChatGPT session and use the Videlity companion.",
      );
      if (editVersion.current === queuedVersion) onProduction();
      else
        notify(
          "The saved brief was queued. Your newer edits remain unsaved in this editor.",
        );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setQueuing(false);
    }
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const ids = EDITOR_TABS.map((entry) => entry.id);
    const index = ids.indexOf(tab);
    let next: EditorTabId | null = null;
    if (event.key === "ArrowRight") {
      next = ids[(index + 1) % ids.length];
    } else if (event.key === "ArrowLeft") {
      next = ids[(index + ids.length - 1) % ids.length];
    } else if (event.key === "Home") {
      next = ids[0];
    } else if (event.key === "End") {
      next = ids[ids.length - 1];
    }
    if (!next) return;
    event.preventDefault();
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <>
      <button className="back-link" onClick={onClose}>
        <ArrowLeft size={15} /> All ideas
      </button>

      <div className="page-heading episode-editor-heading">
        <div>
          <span className="field-hint">
            {settings.label} · {draft.aspectRatio} ·{" "}
            {formatDuration(draft.durationSeconds)}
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
            {EDITOR_TABS.map((item) => (
              <button
                id={`tab-${item.id}`}
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`panel-${item.id}`}
                className={tab === item.id ? "active" : ""}
                key={item.id}
                onClick={() => setTab(item.id)}
                onKeyDown={handleTabKeyDown}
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
              <EpisodeBriefTab
                draft={draft}
                workspace={workspace}
                invalidDuration={invalidDuration}
                onPatch={set}
              />
            )}
            {tab === "storyboard" && (
              <EpisodeStoryboardTab
                draft={draft}
                timingIssues={timingIssues}
                notify={notify}
                onPatch={set}
              />
            )}
            {tab === "dreamina" && (
              <EpisodePromptsTab
                draft={draft}
                workspace={workspace}
                notify={notify}
                onPatch={set}
              />
            )}
            {tab === "roughcut" && (
              <RoughCutEditor
                episode={draft}
                workspace={workspace}
                onChange={(roughCut) => set({ roughCut })}
                notify={notify}
              />
            )}
            {tab === "publishing" && (
              <EpisodePublishingTab draft={draft} onPatch={set} />
            )}
          </div>
        </div>

        <EpisodeAside
          draft={draft}
          formatLabel={settings.label}
          issues={issues}
          hasActiveRun={Boolean(activeRun)}
          queuing={queuing}
          isSaving={isSaving}
          onQueue={() => {
            void queue();
          }}
          onOpenBrief={() => setBriefOpen(true)}
          onOpenTemplate={() => setTemplateOpen(true)}
        />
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

function EpisodeAside({
  draft,
  formatLabel,
  issues,
  hasActiveRun,
  queuing,
  isSaving,
  onQueue,
  onOpenBrief,
  onOpenTemplate,
}: {
  draft: Episode;
  formatLabel: string;
  issues: string[];
  hasActiveRun: boolean;
  queuing: boolean;
  isSaving: boolean;
  onQueue: () => void;
  onOpenBrief: () => void;
  onOpenTemplate: () => void;
}) {
  return (
    <aside className="editor-aside">
      <section className="readiness-card">
        <div className="readiness-head">
          <span className="toolkit-icon orange">
            <Clapperboard size={22} />
          </span>
          <span className="field-hint">Production readiness</span>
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
        <p className="readiness-count">
          {issues.length ? `${issues.length} items to review` : formatLabel}
        </p>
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
          isDisabled={issues.length > 0 || hasActiveRun || queuing || isSaving}
          onPress={onQueue}
        >
          <Clapperboard size={16} />
          {hasActiveRun
            ? "Already in production"
            : queuing
              ? "Queuing…"
              : "Queue production"}
        </Button>
        <span className="field-hint">
          Queues a saved brief. Your ChatGPT companion performs the work in its
          own session.
        </span>
      </section>

      <section className="aside-note">
        <Sparkles size={19} />
        <h3>Still finding the story?</h3>
        <p>
          Take this work in progress into ChatGPT. Brainstorm before you commit
          to production.
        </p>
        <button className="text-link" onClick={onOpenBrief}>
          Preview handoff <ArrowRight size={14} />
        </button>
      </section>

      <div className="aside-actions">
        <Button variant="ghost" fullWidth onPress={onOpenTemplate}>
          <Copy size={15} /> Save as template
        </Button>
        <Button
          variant="ghost"
          fullWidth
          onPress={() =>
            downloadJson(draft, `${safeSlug(draft.title)}.json`)
          }
        >
          <Download size={15} /> Export episode JSON
        </Button>
      </div>
    </aside>
  );
}
