"use client";

import {
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Film,
  Lightbulb,
  MoreHorizontal,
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
  { id: "flow", label: "Flow & Music", icon: Sparkles },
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
  const [readinessHovered, setReadinessHovered] = useState(false);
  const [readinessPinned, setReadinessPinned] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const readinessRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const readinessOpen = readinessHovered || readinessPinned;

  useEffect(() => {
    if (!readinessPinned && !menuOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setReadinessPinned(false);
        setReadinessHovered(false);
        setMenuOpen(false);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (readinessPinned && !readinessRef.current?.contains(target)) {
        setReadinessPinned(false);
      }
      if (menuOpen && !menuRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [readinessPinned, menuOpen]);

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
  const hasActiveRun = runs.some(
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
        "Production brief queued. Open Google Flow or Flow Music to generate clips and tracks.",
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

  const totalReadinessChecks = 7 + validationIssues.length;
  const passedReadinessChecks = Math.max(
    0,
    totalReadinessChecks - issues.length,
  );

  return (
    <>
      <button className="back-link" onClick={onClose}>
        <ArrowLeft size={15} /> All ideas
      </button>

      <div className="page-heading episode-editor-heading">
        <h1>{draft.title}</h1>
      </div>

      <div className="editor-sticky-bar" role="region" aria-label="Episode status and actions">
        <div className="editor-sticky-meta">
          <Status value={draft.status} />
          <span className="editor-format-meta tabular-nums">
            {settings.label} · {draft.aspectRatio} ·{" "}
            {formatDuration(draft.durationSeconds)}
          </span>
          <span className={dirty ? "unsaved" : "muted"}>
            {dirty ? "● Unsaved changes" : "All changes saved"}
          </span>
        </div>

        <div className="editor-sticky-actions">
          <div
            ref={readinessRef}
            className="readiness-popover-wrap"
            onMouseEnter={() => setReadinessHovered(true)}
            onMouseLeave={() => setReadinessHovered(false)}
          >
            <button
              type="button"
              className={`readiness-pill ${issues.length === 0 ? "is-ready" : ""}`}
              aria-expanded={readinessOpen}
              aria-haspopup="dialog"
              onClick={() => {
                setMenuOpen(false);
                setReadinessPinned((open) => !open);
              }}
            >
              <i aria-hidden="true" />
              <span className="tabular-nums">
                {passedReadinessChecks}/{totalReadinessChecks} Ready
              </span>
            </button>

            {readinessOpen && (
              <div
                className="readiness-popover"
                role="dialog"
                aria-label="Production readiness checklist"
              >
                <div className="readiness-popover-head">
                  <strong>Readiness</strong>
                  <span className="tabular-nums">
                    {passedReadinessChecks}/{totalReadinessChecks}
                  </span>
                </div>
                {issues.length ? (
                  <ul>
                    {issues.map((issue, index) => (
                      <li key={`${index}-${issue}`}>
                        <span aria-hidden="true" />
                        {issue}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="readiness-done">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    All essentials covered
                  </div>
                )}
              </div>
            )}
          </div>

          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              void save();
            }}
            isDisabled={isSaving || !dirty}
          >
            <Save size={15} />
            {isSaving ? "Saving…" : "Save episode"}
          </Button>

          <Button
            className="accent-button"
            size="sm"
            aria-label={
              hasActiveRun
                ? "Already in production"
                : queuing
                  ? "Queuing…"
                  : "Queue production"
            }
            isDisabled={
              issues.length > 0 || hasActiveRun || queuing || isSaving
            }
            onPress={() => {
              void queue();
            }}
          >
            <Clapperboard size={15} />
            {hasActiveRun ? "In queue" : queuing ? "Queuing…" : "Queue"}
          </Button>

          <div ref={menuRef} className="editor-overflow-wrap">
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              aria-label="Episode actions"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onPress={() => {
                setReadinessPinned(false);
                setReadinessHovered(false);
                setMenuOpen((open) => !open);
              }}
            >
              <MoreHorizontal size={17} aria-hidden="true" />
            </Button>

            {menuOpen && (
              <div className="editor-overflow-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setBriefOpen(true);
                  }}
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  Preview handoff
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    setTemplateOpen(true);
                  }}
                >
                  <Copy size={14} aria-hidden="true" />
                  Save as template
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    downloadJson(draft, `${safeSlug(draft.title)}.json`);
                  }}
                >
                  <Download size={14} aria-hidden="true" />
                  Export episode JSON
                </button>
              </div>
            )}
          </div>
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
                data-tour={`episode-tab-${item.id}`}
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
                workspace={workspace}
                timingIssues={timingIssues}
                notify={notify}
                onPatch={set}
              />
            )}
            {tab === "flow" && (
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
