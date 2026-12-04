"use client";

import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
  ExternalLink,
  Link2,
  Radio,
  RefreshCw,
  ShieldCheck,
  Square,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  channelSchema,
  resourceKinds,
  runResultSchema,
  videoFormatSettings,
  workspaceSchema,
  type Episode,
  type ProductionRun,
  type RunResult,
} from "@/lib/domain";
import {
  BackupSection,
  ChannelProfileSection,
  CompanionSetupSection,
  GoogleFlowSection,
  HybridDaemonSection,
  SettingsAside,
} from "./settings-panels";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  SelectField,
  Status,
  copyText,
  errorText,
  formatDuration,
  humanize,
  type Notify,
} from "./ui";

const PRODUCTION_FILTERS = [
  { id: "all", label: "All runs" },
  { id: "active", label: "In progress" },
  { id: "finished", label: "Finished" },
] as const;

export function Production({
  notify,
  onOpen,
}: {
  notify: Notify;
  onOpen: (episode: Episode) => void;
}) {
  const { workspace, runs, cancelRun, refresh } = useStudio();
  const [filter, setFilter] = useState("all");
  const [attaching, setAttaching] = useState<ProductionRun | null>(null);

  const visible = [...runs]
    .filter(
      (run) =>
        filter === "all" ||
        (filter === "active"
          ? ["queued", "in_progress"].includes(run.status)
          : filter === "finished"
            ? ["completed", "failed", "cancelled"].includes(run.status)
            : run.status === filter),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const active = runs.filter((run) =>
    ["queued", "in_progress"].includes(run.status),
  );

  const cancel = async (run: ProductionRun) => {
    if (
      !window.confirm(
        "Cancel this production run? This stops result reporting here; it cannot stop a Dreamina job already running in your separate session.",
      )
    ) {
      return;
    }
    try {
      await cancelRun(run.id);
      notify(
        "Run cancelled. Stop any external generation separately if needed.",
      );
    } catch (error) {
      notify(errorText(error), "error");
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            Let’s make it <em>real.</em>
          </h1>
          <p>
            Follow queued production runs, collect outputs, and verify every
            final frame.
          </p>
        </div>
        <Button
          variant="secondary"
          onPress={() => {
            void refresh().catch((error) => notify(errorText(error), "error"));
          }}
        >
          <RefreshCw size={16} aria-hidden="true" /> Check for updates
        </Button>
      </div>

      <section className="production-status-bar">
        <div className="production-status-head">
          <Radio size={18} aria-hidden="true" />
          <span className="connection-label tabular-nums">
            <i aria-hidden="true" />
            {`${active.length} active run${active.length === 1 ? "" : "s"} · updates checked automatically`}
          </span>
        </div>
        <details className="sf-details">
          <summary>How companion runs work</summary>
          <div className="sf-details-body">
            <p className="field-hint">
              Queue a complete episode from the episode studio, then ask your
              ChatGPT companion to pick up the brief. Dreamina executes in your
              separately authorized session, and progress and accessible output
              links return to this workspace.
            </p>
          </div>
        </details>
      </section>

      <div className="production-toolbar">
        <div
          className="segmented-control"
          role="group"
          aria-label="Filter production runs"
        >
          {PRODUCTION_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={filter === item.id ? "active" : ""}
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="muted tabular-nums">
          {visible.length} run{visible.length === 1 ? "" : "s"}
        </span>
      </div>

      {visible.length ? (
        <div className="production-list">
          {visible.map((run) => {
            const episode = workspace.episodes.find(
              (item) => item.id === run.episodeId,
            );
            const isActiveRun = ["queued", "in_progress"].includes(run.status);

            return (
              <article className="production-card" key={run.id}>
                <div className="production-card-header">
                  <div className="run-marker" aria-hidden="true">
                    <Clapperboard size={22} />
                  </div>
                  <div>
                    <h3>{episode?.title || "Archived episode"}</h3>
                    <span className="tabular-nums">
                      Started{" "}
                      {new Date(run.createdAt).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <Status value={run.status} />
                </div>

                {episode && (
                  <p className="run-format tabular-nums">
                    Current draft: {videoFormatSettings[episode.format].label} ·{" "}
                    {episode.aspectRatio} ·{" "}
                    {formatDuration(episode.durationSeconds)}. This run uses its
                    queued brief snapshot.
                  </p>
                )}

                <div className="run-progress">
                  <div>
                    <span>
                      {run.message ||
                        (run.status === "queued"
                          ? "Waiting for your ChatGPT companion to pick up the brief."
                          : humanize(run.status))}
                    </span>
                    <strong className="tabular-nums">{run.progress}%</strong>
                  </div>
                  <div className="progress-track">
                    <span style={{ width: `${run.progress}%` }} />
                  </div>
                </div>

                {run.result && (
                  <div className="run-results">
                    <div className="subsection-heading">
                      <h4>
                        <CheckCircle2 size={16} aria-hidden="true" /> Production
                        result
                      </h4>
                    </div>
                    <p>{run.result.summary}</p>
                    <div className="output-links">
                      {run.result.outputs.map((output, index) => (
                        <a
                          key={`${output.url}-${index}`}
                          href={
                            output.resourceId
                              ? `/api/resources/${output.resourceId}/open`
                              : output.url
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <span className="output-icon" aria-hidden="true">
                            {output.kind === "video" ? (
                              <Clapperboard size={19} />
                            ) : (
                              <Link2 size={19} />
                            )}
                          </span>
                          <span>
                            <strong>{output.label}</strong>
                            <small>
                              {humanize(output.kind)} ·{" "}
                              {output.resourceId
                                ? "private stored file"
                                : "external HTTPS link"}
                            </small>
                          </span>
                          <ExternalLink size={16} aria-hidden="true" />
                        </a>
                      ))}
                    </div>
                    {run.result.notes && (
                      <p className="result-notes">{run.result.notes}</p>
                    )}
                    <p className="field-hint">
                      External output links can expire. Download originals and
                      upload them to the Resource library for durable storage.
                    </p>
                  </div>
                )}

                <div className="production-card-footer">
                  <code className="tabular-nums" title={run.id}>
                    {run.id.slice(0, 8)}
                  </code>
                  <div className="button-row">
                    {episode && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => onOpen(episode)}
                      >
                        Open episode <ArrowRight size={14} aria-hidden="true" />
                      </Button>
                    )}
                    {isActiveRun && (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onPress={() => {
                            void copyText(
                              `Use my Videlity companion to get_production_brief for run ${run.id}. Read the snapshot, resolve referenced resources, and execute only through my authorized Dreamina session. Ask before spending credits. Report progress with report_production_progress and finish with real accessible output URLs using complete_production. If blocked, report failure honestly.\n\n${run.brief}`,
                              notify,
                            );
                          }}
                        >
                          <Copy size={14} aria-hidden="true" /> Copy run handoff
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onPress={() => setAttaching(run)}
                        >
                          <Upload size={14} aria-hidden="true" /> Attach real
                          results
                        </Button>
                        <Button
                          isIconOnly
                          variant="ghost"
                          size="sm"
                          aria-label="Cancel production run"
                          onPress={() => {
                            void cancel(run);
                          }}
                        >
                          <Square size={14} aria-hidden="true" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={
            filter === "all"
              ? "The next great video is waiting."
              : "Nothing in this lane yet."
          }
          description={
            filter === "all"
              ? "Prepare an episode’s concept, verified facts, storyboard, and Dreamina prompts. Then queue its production brief from the episode studio."
              : "Your production updates will appear here as work moves forward."
          }
        />
      )}

      {attaching && (
        <AttachResultDialog
          run={attaching}
          notify={notify}
          onClose={() => setAttaching(null)}
        />
      )}
    </>
  );
}

function AttachResultDialog({
  run,
  notify,
  onClose,
}: {
  run: ProductionRun;
  notify: Notify;
  onClose: () => void;
}) {
  const { completeRun, isSaving } = useStudio();
  const [result, setResult] = useState<RunResult>({
    summary: "",
    outputs: [{ label: "Final video", url: "", kind: "video" }],
    notes: "Creator-attached result from a separate production session.",
  });
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const updateResult = (updater: (value: RunResult) => RunResult) => {
    setDirty(true);
    setResult(updater);
  };

  const updateOutput = (
    index: number,
    patch: Partial<RunResult["outputs"][number]>,
  ) => {
    updateResult((value) => ({
      ...value,
      outputs: value.outputs.map((item, outputIndex) =>
        outputIndex === index ? { ...item, ...patch } : item,
      ),
    }));
  };

  const close = () => {
    if (busy || isSaving) return;
    if (
      dirty &&
      !window.confirm("Discard unsaved production result details?")
    ) {
      return;
    }
    onClose();
  };

  return (
    <Dialog
      title="Bring the results home."
      description="Attach actual outputs from your external production session. This marks the run complete."
      onClose={close}
      wide
      busy={busy || isSaving}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = runResultSchema.safeParse(result);
          if (!parsed.success) {
            setError(
              parsed.error.issues.map((issue) => issue.message).join(" "),
            );
            return;
          }
          setBusy(true);
          void completeRun(run.id, parsed.data)
            .then(() => {
              notify(
                "Real results attached. The run is ready for your review.",
              );
              onClose();
            })
            .catch((cause) => setError(errorText(cause)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="info-callout">
          <ShieldCheck size={18} aria-hidden="true" />
          <p>
            Use a real HTTPS output URL you can open. ChatGPT sandbox paths and
            local file paths cannot be accessed by this web app. Upload
            downloaded files to your Resource library for durable storage.
          </p>
        </div>
        <Field
          label="What was produced?"
          multiline
          value={result.summary}
          onChange={(summary) =>
            updateResult((value) => ({ ...value, summary }))
          }
          required
        />
        {result.outputs.map((output, index) => (
          <div className="fact-card" key={index}>
            <div className="subsection-heading">
              <span className="eyebrow">Output {index + 1}</span>
              {result.outputs.length > 1 && (
                <Button
                  variant="ghost"
                  isIconOnly
                  size="sm"
                  aria-label={`Remove output ${index + 1}`}
                  onPress={() =>
                    updateResult((value) => ({
                      ...value,
                      outputs: value.outputs.filter(
                        (_, outputIndex) => outputIndex !== index,
                      ),
                    }))
                  }
                >
                  <X size={15} aria-hidden="true" />
                </Button>
              )}
            </div>
            <div className="form-grid">
              <Field
                label={`Output label ${index + 1}`}
                value={output.label}
                onChange={(label) => updateOutput(index, { label })}
                required
              />
              <SelectField
                label={`Output type ${index + 1}`}
                value={output.kind}
                onChange={(kind) =>
                  updateOutput(index, { kind: kind as typeof output.kind })
                }
              >
                {resourceKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {humanize(kind)}
                  </option>
                ))}
              </SelectField>
            </div>
            <Field
              label={`Output URL ${index + 1}`}
              type="url"
              value={output.url}
              onChange={(url) => updateOutput(index, { url })}
              placeholder="https://…"
              required
            />
          </div>
        ))}
        <Button
          variant="ghost"
          size="sm"
          onPress={() =>
            updateResult((value) => ({
              ...value,
              outputs: [
                ...value.outputs,
                { label: "", url: "", kind: "link" },
              ],
            }))
          }
        >
          Add another output
        </Button>
        <Field
          label="Production notes"
          multiline
          value={result.notes}
          onChange={(notes) => updateResult((value) => ({ ...value, notes }))}
        />
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" onPress={close} isDisabled={busy}>
            Cancel
          </Button>
          <Button
            className="accent-button"
            type="submit"
            isDisabled={busy || isSaving}
          >
            {busy ? "Attaching…" : "Attach results & complete"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Settings({
  notify,
  onDirtyChange,
}: {
  notify: Notify;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const {
    workspace,
    updateWorkspace,
    user,
    signOut,
    revision,
    lastSaved,
    isSaving,
    daemon,
    syncStatus,
    pairDaemon,
    disconnectDaemon,
    syncNow,
    conflictVersion = 0,
  } = useStudio();

  const [channel, setChannel] = useState(() =>
    structuredClone(workspace.channel),
  );
  const [source, setSource] = useState(workspace.channel);
  const [resolvedSync, setResolvedSync] = useState(conflictVersion);
  const notifiedSyncRef = useRef(conflictVersion);
  const [dirty, setDirty] = useState(false);
  const editVersion = useRef(0);
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [origin] = useState(() =>
    typeof window === "undefined" ? "" : window.location.origin,
  );
  const importInput = useRef<HTMLInputElement>(null);

  if (conflictVersion !== resolvedSync) {
    setResolvedSync(conflictVersion);
    setSource(workspace.channel);
    setChannel(structuredClone(workspace.channel));
    setDirty(false);
    setError("");
  } else if (workspace.channel !== source) {
    setSource(workspace.channel);
    if (!dirty) setChannel(structuredClone(workspace.channel));
  }

  useEffect(() => {
    if (conflictVersion > 0 && notifiedSyncRef.current !== conflictVersion) {
      notifiedSyncRef.current = conflictVersion;
      onDirtyChange?.(false);
    }
  }, [conflictVersion, onDirtyChange]);

  const update = (patch: Partial<typeof channel>) => {
    editVersion.current += 1;
    setChannel((value) => ({ ...value, ...patch }));
    setDirty(true);
    onDirtyChange?.(true);
  };

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = async () => {
    const submittedVersion = editVersion.current;
    const parsed = channelSchema.safeParse(channel);
    if (!parsed.success) {
      setError(parsed.error.issues.map((issue) => issue.message).join(" "));
      return;
    }
    try {
      await updateWorkspace({ ...workspace, channel: parsed.data });
      const hasNewerEdits = editVersion.current !== submittedVersion;
      if (!hasNewerEdits) {
        setChannel(parsed.data);
        setDirty(false);
        onDirtyChange?.(false);
      }
      setError("");
      notify(
        hasNewerEdits
          ? "Earlier profile changes saved. Your newer edits are still unsaved."
          : "Your channel profile is saved.",
      );
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  const importFile = async (file?: File) => {
    if (!file) return;
    setImporting(true);
    try {
      if (file.size > 2 * 1024 * 1024) {
        throw new Error("Choose a workspace JSON file smaller than 2 MB.");
      }
      const parsed = workspaceSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        throw new Error(
          `This workspace backup is invalid: ${parsed.error.issues[0]?.message || "Check the schema."}`,
        );
      }
      if (
        !window.confirm(
          `Replace this workspace with “${parsed.data.channel.name}”? This replaces saved episode, resource, character, and template records. Stored files and production history are not included in the backup.`,
        )
      ) {
        return;
      }
      await updateWorkspace(parsed.data);
      setChannel(parsed.data.channel);
      setDirty(false);
      onDirtyChange?.(false);
      notify(
        "Workspace imported. File references need their original Storage objects.",
      );
    } catch (cause) {
      setError(errorText(cause));
      notify("Import was not applied.", "error");
    } finally {
      setImporting(false);
      if (importInput.current) importInput.current.value = "";
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            Your channel.
            <br />
            <em>Your creative rules.</em>
          </h1>
          <p>
            The context that keeps every new idea unmistakably Oops Protocol.
          </p>
        </div>
        <Button
          className="accent-button"
          isDisabled={isSaving || !dirty}
          onPress={() => {
            void save();
          }}
        >
          {isSaving ? "Saving…" : "Save channel profile"}
          <Check size={16} aria-hidden="true" />
        </Button>
      </div>

      {error && <ErrorMessage error={error} />}

      <div className="settings-layout">
        <div className="settings-main">
          <ChannelProfileSection
            channel={channel}
            dirty={dirty}
            isSaving={isSaving}
            onUpdate={update}
            onSave={() => {
              void save();
            }}
          />
          <CompanionSetupSection origin={origin} notify={notify} />
          <GoogleFlowSection />
          <HybridDaemonSection
            daemon={daemon}
            syncStatus={syncStatus}
            revision={revision}
            dirty={dirty}
            isSaving={isSaving}
            pairDaemon={pairDaemon}
            disconnectDaemon={disconnectDaemon}
            syncNow={syncNow}
            notify={notify}
          />
          <BackupSection
            workspace={workspace}
            channel={channel}
            dirty={dirty}
            importing={importing}
            isSaving={isSaving}
            importInput={importInput}
            onImportFile={(file) => {
              void importFile(file);
            }}
          />
        </div>

        <SettingsAside
          syncStatus={syncStatus}
          daemon={daemon}
          hasUser={Boolean(user)}
          userEmail={user?.email}
          revision={revision}
          lastSaved={lastSaved}
          dirty={dirty}
          isSaving={isSaving}
          onSignOut={() => {
            void signOut().catch((cause) => notify(errorText(cause), "error"));
          }}
        />
      </div>
    </>
  );
}
