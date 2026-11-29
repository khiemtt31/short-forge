"use client";

import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  HardDrive,
  Link2,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Video,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  channelSchema,
  runResultSchema,
  workspaceSchema,
  resourceKinds,
  videoFormatSettings,
  type Episode,
  type ProductionRun,
  type RunResult,
} from "@/lib/domain";
import {
  Button,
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
    )
      return;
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
          <span className="eyebrow">FROM WORDS TO FRAMES</span>
          <h1>
            Let’s make it <em>real.</em>
          </h1>
          <p>
            Follow your production, collect the results, and give every frame a
            final look.
          </p>
        </div>
        <Button
          variant="secondary"
          onPress={() => {
            void refresh().catch((error) => notify(errorText(error), "error"));
          }}
        >
          <RefreshCw size={16} /> Check for updates
        </Button>
      </div>
      <section className="production-explainer">
        <div className="production-icon">
          <Radio size={28} strokeWidth={1.4} />
        </div>
        <div>
          <span className="eyebrow">
            YOUR CHATGPT SESSION. CONNECTED TO YOUR STUDIO.
          </span>
          <h2>Create there. Keep everything here.</h2>
          <p>
            Queue a complete episode, then ask your ChatGPT companion to pick it
            up. Dreamina runs in that separately authorized session. Progress
            and real results come back to this workspace.
          </p>
          <span className="connection-label">
            <i />
            {`${active.length} active run${active.length === 1 ? "" : "s"} · updates checked automatically`}
          </span>
        </div>
      </section>
      <div className="production-toolbar">
        <div className="segmented-control" aria-label="Filter production runs">
          {[
            { id: "all", label: "All runs" },
            { id: "active", label: "In progress" },
            { id: "finished", label: "Finished" },
          ].map((item) => (
            <button
              key={item.id}
              className={filter === item.id ? "active" : ""}
              onClick={() => setFilter(item.id)}
              aria-pressed={filter === item.id}
            >
              {item.label}
            </button>
          ))}
        </div>
        <span className="muted">
          {visible.length} run{visible.length === 1 ? "" : "s"}
        </span>
      </div>
      {visible.length ? (
        <div className="production-list">
          {visible.map((run) => {
            const episode = workspace.episodes.find(
              (item) => item.id === run.episodeId,
            );
            return (
              <article className="production-card" key={run.id}>
                <div className="production-card-header">
                  <div className="run-marker">
                    <Clapperboard size={22} />
                  </div>
                  <div>
                    <h3>{episode?.title || "Archived episode"}</h3>
                    <span>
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
                  <p className="run-format">
                    Current draft: {videoFormatSettings[episode.format].label} ·{" "}
                    {episode.aspectRatio} · {formatDuration(episode.durationSeconds)}.
                    {" "}This run uses its queued brief snapshot.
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
                    <strong>{run.progress}%</strong>
                  </div>
                  <div className="progress-track">
                    <span style={{ width: `${run.progress}%` }} />
                  </div>
                </div>
                {run.result && (
                  <div className="run-results">
                    <div className="subsection-heading">
                      <h4>
                        <CheckCircle2 size={16} /> Production result
                      </h4>
                      <span className="eyebrow">REPORTED OUTPUTS</span>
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
                          <span className="output-icon">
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
                          <ExternalLink size={16} />
                        </a>
                      ))}
                    </div>
                    {run.result.notes && (
                      <p className="result-notes">{run.result.notes}</p>
                    )}
                    <p className="field-hint">
                      External output links can expire. Download the originals
                      and upload them to the Resource library to keep your own
                      copy.
                    </p>
                  </div>
                )}
                <div className="production-card-footer">
                  <code title={run.id}>{run.id.slice(0, 8)}</code>
                  <div className="button-row">
                    {episode && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => onOpen(episode)}
                      >
                        Open episode <ArrowRight size={14} />
                      </Button>
                    )}
                    {["queued", "in_progress"].includes(run.status) && (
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
                          <Copy size={14} /> Copy run handoff
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onPress={() => setAttaching(run)}
                        >
                          <Upload size={14} /> Attach real results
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
                          <Square size={14} />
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
  const close = () => {
    if (busy || isSaving) return;
    if (
      dirty &&
      !window.confirm("Discard unsaved production result details?")
    )
      return;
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
            .catch((error) => setError(errorText(error)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="info-callout">
          <ShieldCheck size={18} />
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
              <span className="eyebrow">OUTPUT {index + 1}</span>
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
                  <X size={15} />
                </Button>
              )}
            </div>
            <div className="form-grid">
              <Field
                label={`Output label ${index + 1}`}
                value={output.label}
                onChange={(label) =>
                  updateResult((value) => ({
                    ...value,
                    outputs: value.outputs.map((item, outputIndex) =>
                      outputIndex === index ? { ...item, label } : item,
                    ),
                  }))
                }
                required
              />
              <SelectField
                label={`Output type ${index + 1}`}
                value={output.kind}
                onChange={(kind) =>
                  updateResult((value) => ({
                    ...value,
                    outputs: value.outputs.map((item, outputIndex) =>
                      outputIndex === index
                        ? { ...item, kind: kind as typeof output.kind }
                        : item,
                    ),
                  }))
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
              onChange={(url) =>
                updateResult((value) => ({
                  ...value,
                  outputs: value.outputs.map((item, outputIndex) =>
                    outputIndex === index ? { ...item, url } : item,
                  ),
                }))
              }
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
              outputs: [...value.outputs, { label: "", url: "", kind: "link" }],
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
  const [daemonUrl, setDaemonUrl] = useState(
    () => daemon?.url || "http://127.0.0.1:47821",
  );
  const [pairingToken, setPairingToken] = useState("");
  const [pairingBusy, setPairingBusy] = useState(false);
  const [daemonFormError, setDaemonFormError] = useState("");
  const [syncingNow, setSyncingNow] = useState(false);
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
      notify(hasNewerEdits
        ? "Earlier profile changes saved. Your newer edits are still unsaved."
        : "Your channel profile is saved.");
    } catch (error) {
      setError(errorText(error));
    }
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    setImporting(true);
    try {
      if (file.size > 2 * 1024 * 1024)
        throw new Error("Choose a workspace JSON file smaller than 2 MB.");
      const parsed = workspaceSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success)
        throw new Error(
          `This workspace backup is invalid: ${parsed.error.issues[0]?.message || "Check the schema."}`,
        );
      if (
        !window.confirm(
          `Replace this workspace with “${parsed.data.channel.name}”? This replaces saved episode, resource, character, and template records. Stored files and production history are not included in the backup.`,
        )
      )
        return;
      await updateWorkspace(parsed.data);
      setChannel(parsed.data.channel);
      setDirty(false);
      onDirtyChange?.(false);
      notify(
        "Workspace imported. File references need their original Storage objects.",
      );
    } catch (error) {
      setError(errorText(error));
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
          <span className="eyebrow">MAKE THE STUDIO YOURS</span>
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
          <Check size={16} />
        </Button>
      </div>
      {error && <ErrorMessage error={error} />}
      <div className="settings-layout">
        <div className="settings-main">
          <section className="settings-section">
            <SectionHeading
              title="The channel at a glance"
              description="This profile becomes part of every production brief."
            />
            <div className="form-grid">
              <Field
                label="Channel name"
                value={channel.name}
                onChange={(name) => update({ name })}
                required
                maxLength={100}
              />
              <Field
                label="Tagline"
                value={channel.tagline}
                onChange={(tagline) => update({ tagline })}
              />
            </div>
            <Field
              label="About the channel"
              multiline
              value={channel.description}
              onChange={(description) => update({ description })}
            />
            <Field
              label="Who are we making this for?"
              multiline
              value={channel.audience}
              onChange={(audience) => update({ audience })}
            />
            <Field
              label="Tone & storytelling style"
              multiline
              value={channel.tone}
              onChange={(tone) => update({ tone })}
            />
            <Field
              label="YouTube channel URL"
              type="url"
              value={channel.youtubeUrl}
              onChange={(youtubeUrl) => update({ youtubeUrl })}
              placeholder="https://www.youtube.com/@…"
            />
            <div className="language-row">
              <span>Studio & content language</span>
              <strong>
                English <CheckCircle2 size={15} />
              </strong>
            </div>
            <Field
              label="Production guidelines & non-negotiables"
              multiline
              value={channel.guidelines}
              onChange={(guidelines) => update({ guidelines })}
            />
            <div className="section-foot">
              <span className={dirty ? "unsaved" : "muted"}>
                {dirty ? "● Unsaved profile changes" : "Profile saved"}
              </span>
              <Button
                variant="secondary"
                onPress={() => {
                  void save();
                }}
                isDisabled={isSaving || !dirty}
              >
                Save profile
              </Button>
            </div>
          </section>
          <section className="settings-section" id="companion-setup">
            <SectionHeading
              eyebrow="CHATGPT PLUS COMPANION"
              title="Your session. A shared creative context."
              description="Connect Videlity as a tool in your own ChatGPT session. Your existing Plus account stays with ChatGPT."
            />
            <div className="companion-boundary">
              <Sparkles size={23} />
              <div>
                <strong>ChatGPT works alongside this studio.</strong>
                <p>
                  You sign in on ChatGPT, select Videlity, and use Dreamina
                  through your existing authorized session. Videlity receives
                  the progress and outputs your companion reports. It does not
                  embed ChatGPT or inherit its other tools and memories.
                </p>
              </div>
            </div>
            <ol className="setup-steps">
              <li>
                <span>01</span>
                <div>
                  <strong>Configure your private workspace</strong>
                  <p>
                    Fill the Supabase environment variables in{" "}
                    <code>.virtual.env</code>, run the migration, and restrict
                    Google sign-in to an approved account email.
                  </p>
                </div>
              </li>
              <li>
                <span>02</span>
                <div>
                  <strong>Enable the Supabase OAuth server</strong>
                  <p>
                    In Supabase Auth, enable the OAuth 2.1 server and dynamic
                    client registration. Use <code>/connect/consent</code> as
                    the authorization consent path. Configure the custom
                    access-token hook and the exact MCP resource URL as
                    described in the setup guide.
                  </p>
                </div>
              </li>
              <li>
                <span>03</span>
                <div>
                  <strong>Add your companion to ChatGPT</strong>
                  <p>
                    Open ChatGPT → Plugins → Add custom MCP server. Use the
                    server URL below and OAuth authentication. Sign in to
                    Videlity and approve access to your workspace.
                  </p>
                  <div className="copy-code">
                    <code>{origin}/api/mcp</code>
                    <Button
                      variant="ghost"
                      isIconOnly
                      aria-label="Copy MCP server URL"
                      onPress={() => {
                        void copyText(`${origin}/api/mcp`, notify);
                      }}
                    >
                      <Copy size={15} />
                    </Button>
                  </div>
                </div>
              </li>
              <li>
                <span>04</span>
                <div>
                  <strong>Bring an idea into the conversation</strong>
                  <p>
                    Open an episode, copy its ChatGPT handoff, and use the
                    Videlity companion. The companion can read your brief and
                    report real production results back here.
                  </p>
                </div>
              </li>
            </ol>
            <div className="button-row">
              <a
                className="button accent-button"
                href="https://chatgpt.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open ChatGPT <ExternalLink size={15} />
              </a>
              <a
                className="text-link"
                href="https://developers.openai.com/api/docs/guides/custom-mcp-server"
                target="_blank"
                rel="noopener noreferrer"
              >
                Official connection guide <ArrowRight size={14} />
              </a>
            </div>
            <CompanionConnections notify={notify} />
            <p className="field-hint">
              Availability depends on your ChatGPT account and permissions.
              Direct ChatGPT-plan-powered chat inside a hosted app has separate
              OpenAI access requirements. The companion does not require a
              separately billed OpenAI API key.
            </p>
          </section>
          <section className="settings-section" id="google-flow-setup">
            <SectionHeading
              eyebrow="GOOGLE FLOW / VEO WORKFLOW"
              title="Multi-provider AI video without session spoofing."
              description="Pair your authorized Google AI Pro / Ultra / Flow session with Videlity prompt packs, or optionally configure a server-side Gemini API key."
            />
            <div className="companion-boundary">
              <Video size={23} />
              <div>
                <strong>Authorized external handoff + optional BYO API.</strong>
                <p>
                  Consumer Google subscriptions (Flow / Veo / Gemini web) do not
                  include free programmatic video API quotas. Videlity formats
                  copyable scene prompt packs with aspect ratios and reference
                  sheets; you generate clips inside your own authorized Flow
                  browser session, drop them into your local takes bin, and
                  compare takes inside the episode editor. Videlity never embeds
                  Flow, scrapes Google cookies, or bypasses login gates.
                </p>
              </div>
            </div>
            <div className="flow-workflow-card">
              <ol className="setup-steps">
                <li>
                  <span>01</span>
                  <div>
                    <strong>Build a Flow / Veo prompt pack</strong>
                    <p>
                      Open any episode → <strong>Dreamina prompts</strong> →{" "}
                      <strong>AI Scenes &amp; Google Flow / Veo Takes</strong>,
                      choose <code>Google Flow / Veo</code> per scene, and click{" "}
                      <strong>Copy Google Flow / Veo prompt pack</strong>.
                    </p>
                  </div>
                </li>
                <li>
                  <span>02</span>
                  <div>
                    <strong>Generate in your authorized Flow session</strong>
                    <p>
                      Run the shots in Google Flow / Veo using your own Google
                      account credits, download the resulting MP4 clips into{" "}
                      <code>episodes/&lt;id&gt;/takes/</code>, and log each take
                      in Videlity to pick a winner.
                    </p>
                  </div>
                </li>
                <li>
                  <span>03</span>
                  <div>
                    <strong>Optional server-side GEMINI_API_KEY</strong>
                    <p>
                      If you configure a billed <code>GEMINI_API_KEY</code> on
                      your server environment (never exposed to browser storage
                      or client code), <code>POST /api/ai/veo</code> becomes
                      available from each AI scene card. When absent, the route
                      stays disabled without pretending generation succeeded.
                    </p>
                  </div>
                </li>
              </ol>
              <div className="button-row">
                <a
                  className="button accent-button"
                  href="https://labs.google/fx/tools/flow"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Google Flow <ExternalLink size={15} />
                </a>
                <a
                  className="text-link"
                  href="https://ai.google.dev/gemini-api/docs/video"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Official Gemini Veo API docs <ArrowRight size={14} />
                </a>
              </div>
            </div>
          </section>
          <section className="settings-section" id="hybrid-daemon-setup">
            <SectionHeading
              eyebrow="HYBRID STORAGE & LOCAL DAEMON"
              title="Local Companion Daemon & cloud sync."
              description="Save drafts locally in OPFS/IndexedDB and pair your loopback daemon (127.0.0.1) for >100 MB media, native FFmpeg proxies, and CapCut bundles."
            />
            <div className="daemon-status-strip">
              <div>
                <span className="eyebrow">HYBRID SYNC STATUS</span>
                <div className="daemon-status-pills">
                  <span className={`sync-pill sync-${syncStatus ?? "synced"}`}>
                    <i />
                    {syncStatus === "local_ahead"
                      ? "Local ahead"
                      : syncStatus === "remote_ahead"
                        ? "Remote ahead"
                        : syncStatus === "conflict"
                          ? "Conflict"
                          : syncStatus === "offline"
                            ? "Offline"
                            : "Synced"}
                  </span>
                  <span
                    className={`sync-pill ${daemon?.connected ? "daemon-pill" : "sync-offline"}`}
                  >
                    <i />
                    {daemon?.connected ? "Daemon ready" : "Daemon disconnected"}
                  </span>
                  <span className="muted">Revision {revision ?? 0}</span>
                </div>
              </div>
              {typeof syncNow === "function" && (
                <Button
                  variant="secondary"
                  size="sm"
                  isDisabled={isSaving || syncingNow}
                  onPress={() => {
                    if (dirty && syncStatus !== "local_ahead") {
                      notify(
                        "Save your channel profile changes before syncing.",
                        "error",
                      );
                      return;
                    }
                    setSyncingNow(true);
                    void syncNow()
                      .then(() => notify("Workspace sync checked."))
                      .catch((cause) => notify(errorText(cause), "error"))
                      .finally(() => setSyncingNow(false));
                  }}
                >
                  <RefreshCw size={14} />
                  {syncingNow ? "Syncing…" : "Sync now"}
                </Button>
              )}
            </div>

            <form
              className="daemon-pair-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (typeof pairDaemon !== "function") return;
                setDaemonFormError("");
                setPairingBusy(true);
                void pairDaemon(daemonUrl, pairingToken)
                  .then(() => {
                    setPairingToken("");
                    notify("Local Companion Daemon paired in memory.");
                  })
                  .catch((cause) => setDaemonFormError(errorText(cause)))
                  .finally(() => setPairingBusy(false));
              }}
            >
              <div className="form-grid">
                <Field
                  label="Loopback daemon URL"
                  type="url"
                  value={daemonUrl}
                  onChange={setDaemonUrl}
                  placeholder="http://127.0.0.1:47821"
                  hint="Loopback HTTP only (127.0.0.1 or localhost)."
                />
                <Field
                  label="One-time pairing token"
                  type="password"
                  value={pairingToken}
                  onChange={setPairingToken}
                  placeholder="Paste token printed by daemon…"
                  autoComplete="off"
                  hint="Kept in memory only for this session; never saved to browser storage."
                />
              </div>
              {(daemonFormError || daemon?.error) && (
                <ErrorMessage error={daemonFormError || daemon?.error || ""} />
              )}
              <div className="button-row">
                {typeof pairDaemon === "function" && (
                  <Button
                    type="submit"
                    variant="secondary"
                    isDisabled={pairingBusy}
                  >
                    <Server size={15} />
                    {pairingBusy
                      ? "Pairing…"
                      : daemon?.connected
                        ? "Re-pair daemon"
                        : "Pair daemon"}
                  </Button>
                )}
                {daemon?.connected && typeof disconnectDaemon === "function" && (
                  <Button
                    variant="ghost"
                    onPress={() => {
                      disconnectDaemon();
                      setPairingToken("");
                      notify("Local Companion Daemon disconnected.");
                    }}
                  >
                    Disconnect
                  </Button>
                )}
              </div>
            </form>

            {daemon?.connected && (
              <dl className="daemon-capabilities-grid">
                <div>
                  <dt>Workspace root folder</dt>
                  <dd>
                    <code>{daemon.rootDir || "Reported by daemon"}</code>
                  </dd>
                </div>
                <div>
                  <dt>Native FFmpeg</dt>
                  <dd>
                    {daemon.ffmpegAvailable
                      ? "Available (proxies & rough cuts enabled)"
                      : "Missing on PATH"}
                  </dd>
                </div>
                <div>
                  <dt>Native FFprobe</dt>
                  <dd>
                    {daemon.ffprobeAvailable
                      ? "Available (codec, FPS & duration probing)"
                      : "Missing on PATH"}
                  </dd>
                </div>
              </dl>
            )}
            <p className="field-hint">
              <HardDrive size={12} /> The daemon never receives Supabase
              secret keys, Google OAuth refresh tokens, or ChatGPT cookies.
            </p>
          </section>
          <section className="settings-section">
            <SectionHeading
              title="Keep a copy of your creative world."
              description="Export or restore the workspace records you own."
            />
            <div className="backup-cards">
              <div>
                <Download size={24} />
                <h3>Export workspace</h3>
                <p>
                  Channel, characters, ideas, resources, and templates as a
                  versioned JSON backup.
                </p>
                <Button
                  variant="secondary"
                  onPress={() =>
                    downloadJson(
                      workspace,
                      `videlity-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    )
                  }
                >
                  <Download size={15} /> Export JSON
                </Button>
              </div>
              <div>
                <FileUp size={24} />
                <h3>Restore from a backup</h3>
                <p>
                  Validate and replace workspace records. Downloaded media files
                  and production history are separate.
                </p>
                <input
                  ref={importInput}
                  className="visually-hidden"
                  aria-label="Choose workspace backup"
                  type="file"
                  accept="application/json,.json"
                  onChange={(event) => {
                    void importFile(event.target.files?.[0]);
                  }}
                />
                <Button
                  variant="secondary"
                  onPress={() => importInput.current?.click()}
                  isDisabled={importing || isSaving}
                >
                  <Upload size={15} />
                  {importing ? "Checking backup…" : "Import JSON"}
                </Button>
              </div>
            </div>
            <p className="field-hint">
              Backups contain private creative notes. Keep them somewhere you
              trust. Resource references do not include file bytes, so back up
              Supabase Storage separately. Workspace backups include saved records,
              not unsaved profile edits.
            </p>
            {dirty && (
              <Button
                variant="ghost"
                onPress={() => downloadJson(channel, "videlity-channel-draft.json")}
              >
                <Download size={15} /> Export unsaved profile draft
              </Button>
            )}
          </section>
        </div>
        <aside className="settings-aside">
          <section className="account-card">
            <span className="toolkit-icon mint">
              <ShieldCheck size={24} />
            </span>
            <h3>A space that’s yours.</h3>
            <p>
              Your workspace is protected by owner-only authentication and
              Supabase access policies.
            </p>
            <dl>
              <div>
                <dt>Storage mode</dt>
                <dd>
                  Hybrid local + Supabase cloud (
                  {syncStatus === "local_ahead"
                    ? "Local ahead"
                    : syncStatus === "conflict"
                      ? "Conflict"
                      : syncStatus === "offline"
                        ? "Offline"
                        : "Synced"}
                  )
                </dd>
              </div>
              <div>
                <dt>Local daemon</dt>
                <dd>{daemon?.connected ? "Connected" : "Not paired"}</dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd>{user?.email || "No cloud account"}</dd>
              </div>
              <div>
                <dt>Workspace revision</dt>
                <dd>{revision}</dd>
              </div>
              <div>
                <dt>Last saved</dt>
                <dd>
                  {lastSaved
                    ? new Date(lastSaved).toLocaleTimeString("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                      })
                    : "No edits yet"}
                </dd>
              </div>
            </dl>
            {user && (
              <Button
                variant="secondary"
                fullWidth
                isDisabled={isSaving}
                onPress={() => {
                  if (
                    dirty &&
                    !window.confirm(
                      "Leave your unsaved channel changes and sign out?",
                    )
                  )
                    return;
                  void signOut().catch((error) =>
                    notify(errorText(error), "error"),
                  );
                }}
              >
                Sign out
              </Button>
            )}
          </section>
          <section className="aside-note">
            <Bell size={20} />
            <h3>Results find their way back.</h3>
            <p>
              Production updates appear in your workspace and notifications
              while it’s open. Check back anytime to pick up where you left off.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}

type CompanionGrant = {
  clientId: string;
  name: string;
  grantedAt: string;
  scopes: string[];
};
function CompanionConnections({
  notify,
}: {
  notify: Notify;
}) {
  const [grants, setGrants] = useState<CompanionGrant[]>([]);
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [revoking, setRevoking] = useState<string | null>(null);
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/companion/status", {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error || "The companion grants could not be loaded.",
        );
      setAvailable(data.available === true);
      setGrants(Array.isArray(data.grants) ? data.grants : []);
      setMessage(data.message || "");
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    let disposed = false;
    void fetch("/api/companion/status", {
      cache: "no-store",
      credentials: "same-origin",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok)
          throw new Error(
            data.error || "The companion grants could not be loaded.",
          );
        return data;
      })
      .then((data) => {
        if (!disposed) {
          setAvailable(data.available === true);
          setGrants(Array.isArray(data.grants) ? data.grants : []);
          setMessage(data.message || "");
        }
      })
      .catch((cause) => {
        if (!disposed) setError(errorText(cause));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const revoke = async (grant: CompanionGrant) => {
    if (
      !window.confirm(
        `Revoke ${grant.name || "this companion"} access? Refresh and reconnection will require new consent. An existing access token can remain valid until it expires.`,
      )
    )
      return;
    setRevoking(grant.clientId);
    setError("");
    try {
      const response = await fetch("/api/companion/status", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientId: grant.clientId }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          data.error || "This companion authorization could not be revoked.",
        );
      setGrants((items) =>
        items.filter((item) => item.clientId !== grant.clientId),
      );
      notify(
        "Companion authorization revoked. Existing access tokens may remain valid until expiry.",
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setRevoking(null);
    }
  };
  return (
    <div className="form-section companion-connections">
      <SectionHeading
        title="Authorized companions"
        description="Manage the apps you have permitted to use this studio. Authorization does not prove an active ChatGPT or Dreamina session."
        action={
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              void load();
            }}
            isDisabled={loading}
          >
            <RefreshCw size={14} /> Refresh
          </Button>
        }
      />
      <>
        {loading && (
          <p className="field-hint" role="status">
            Checking authorized companions…
          </p>
        )}
        {error && <ErrorMessage error={error} />}
        {!loading && !error && !grants.length && (
          <p className="inline-empty">
            {available
              ? "No companion authorizations yet. Connect Videlity from ChatGPT to get started."
              : message ||
                "Enable the Supabase OAuth server before connecting a companion."}
          </p>
        )}
        {grants.map((grant) => (
            <div className="companion-grant" key={grant.clientId}>
              <div>
                <span className="eyebrow">AUTHORIZED</span>
                <h4>{grant.name || "Unnamed companion"}</h4>
                <p>
                  Granted{" "}
                  {new Date(grant.grantedAt).toLocaleDateString("en-US")}
                </p>
                <span className="field-hint">{grant.scopes.join(" · ")}</span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={revoking !== null}
                onPress={() => {
                  void revoke(grant);
                }}
              >
                {revoking === grant.clientId ? "Revoking…" : "Revoke access"}
              </Button>
            </div>
        ))}
        <p className="field-hint">
          Revoking removes the OAuth grant and refresh sessions. Existing access
          tokens can remain usable until their expiry. Signing out of this
          studio does not revoke companion grants.
        </p>
      </>
    </div>
  );
}
