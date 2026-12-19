"use client";

import {
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  HardDrive,
  RefreshCw,
  Server,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import type { DaemonState, SyncStatus } from "@/lib/client/studio-provider";
import type { Workspace } from "@/lib/domain";
import {
  Button,
  ErrorMessage,
  Field,
  SectionHeading,
  copyText,
  downloadJson,
  errorText,
  type Notify,
} from "./ui";

type ChannelProfile = Workspace["channel"];

type CompanionGrant = {
  clientId: string;
  name: string;
  grantedAt: string;
  scopes: string[];
};

const SYNC_STATUS_LABELS: Record<SyncStatus, string> = {
  synced: "Synced",
  local_ahead: "Local ahead",
  remote_ahead: "Remote ahead",
  conflict: "Conflict",
  offline: "Offline",
};

export function ChannelProfileSection({
  channel,
  dirty,
  isSaving,
  onUpdate,
  onSave,
}: {
  channel: ChannelProfile;
  dirty: boolean;
  isSaving: boolean;
  onUpdate: (patch: Partial<ChannelProfile>) => void;
  onSave: () => void;
}) {
  return (
    <section className="settings-section">
      <SectionHeading
        title="Channel profile"
        info="Shared context included in every production brief."
      />
      <div className="form-grid">
        <Field
          label="Channel name"
          value={channel.name}
          onChange={(name) => onUpdate({ name })}
          required
          maxLength={100}
        />
        <Field
          label="Tagline"
          value={channel.tagline}
          onChange={(tagline) => onUpdate({ tagline })}
        />
      </div>
      <Field
        label="About the channel"
        multiline
        value={channel.description}
        onChange={(description) => onUpdate({ description })}
      />
      <Field
        label="Who are we making this for?"
        multiline
        value={channel.audience}
        onChange={(audience) => onUpdate({ audience })}
      />
      <Field
        label="Tone & storytelling style"
        multiline
        value={channel.tone}
        onChange={(tone) => onUpdate({ tone })}
      />
      <Field
        label="YouTube channel URL"
        type="url"
        value={channel.youtubeUrl}
        onChange={(youtubeUrl) => onUpdate({ youtubeUrl })}
        placeholder="https://www.youtube.com/@…"
      />
      <div className="language-row">
        <span>Studio &amp; content language</span>
        <strong>
          English <CheckCircle2 size={15} aria-hidden="true" />
        </strong>
      </div>
      <Field
        label="Production guidelines & non-negotiables"
        multiline
        value={channel.guidelines}
        onChange={(guidelines) => onUpdate({ guidelines })}
      />
      <div className="section-foot">
        <span className={dirty ? "unsaved" : "muted"}>
          {dirty ? "● Unsaved profile changes" : "Profile saved"}
        </span>
        <Button
          variant="secondary"
          onPress={onSave}
          isDisabled={isSaving || !dirty}
        >
          Save profile
        </Button>
      </div>
    </section>
  );
}

function CompanionConnections({ notify }: { notify: Notify }) {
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
      if (!response.ok) {
        throw new Error(
          data.error || "The companion grants could not be loaded.",
        );
      }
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
        if (!response.ok) {
          throw new Error(
            data.error || "The companion grants could not be loaded.",
          );
        }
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
    ) {
      return;
    }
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
      if (!response.ok) {
        throw new Error(
          data.error || "This companion authorization could not be revoked.",
        );
      }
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
        info="Manage apps permitted to access this workspace. Authorization does not imply an active ChatGPT or Dreamina browser session."
        action={
          <Button
            variant="ghost"
            size="sm"
            onPress={() => {
              void load();
            }}
            isDisabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </Button>
        }
      />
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
            <h4>{grant.name || "Unnamed companion"}</h4>
            <p className="tabular-nums">
              Authorized · Granted{" "}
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
        Revoking removes the OAuth grant and refresh sessions. Signing out of
        Videlity does not revoke companion grants.
      </p>
    </div>
  );
}

export function CompanionSetupSection({
  origin,
  notify,
}: {
  origin: string;
  notify: Notify;
}) {
  const mcpUrl = `${origin}/api/mcp`;
  return (
    <section className="settings-section" id="companion-setup">
      <SectionHeading
        title="ChatGPT Plus companion"
        info="Connect Videlity as a custom MCP tool inside your own ChatGPT Plus session without a separately billed OpenAI API key."
      />
      <div className="copy-code">
        <code>{mcpUrl}</code>
        <Button
          variant="ghost"
          isIconOnly
          aria-label="Copy MCP server URL"
          onPress={() => {
            void copyText(mcpUrl, notify);
          }}
        >
          <Copy size={15} aria-hidden="true" />
        </Button>
      </div>
      <div className="button-row settings-action-row">
        <a
          className="button accent-button"
          href="https://chatgpt.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open ChatGPT <ExternalLink size={15} aria-hidden="true" />
        </a>
        <a
          className="text-link"
          href="https://developers.openai.com/api/docs/guides/custom-mcp-server"
          target="_blank"
          rel="noopener noreferrer"
        >
          Official connection guide <ArrowRight size={14} aria-hidden="true" />
        </a>
      </div>

      <CompanionConnections notify={notify} />

      <details className="sf-details">
        <summary>Setup guide &amp; session boundary</summary>
        <div className="sf-details-body">
          <p className="field-hint">
            You sign in on ChatGPT, select Videlity, and run Dreamina inside
            your own authorized session. Videlity receives reported progress and
            outputs without embedding ChatGPT or inheriting its memories.
          </p>
          <ol className="setup-steps">
            <li>
              <span>01</span>
              <div>
                <strong>Configure your private workspace</strong>
                <p>
                  Fill the Supabase environment variables in{" "}
                  <code>.virtual.env</code>, run the migration, and restrict
                  Google sign-in to approved emails.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Enable the Supabase OAuth server</strong>
                <p>
                  Enable the OAuth 2.1 server and dynamic client registration in
                  Supabase Auth with <code>/connect/consent</code> as the
                  authorization consent path.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Add your companion to ChatGPT</strong>
                <p>
                  Open ChatGPT → Plugins → Add custom MCP server, paste{" "}
                  <code>{mcpUrl}</code>, and approve access with OAuth.
                </p>
              </div>
            </li>
            <li>
              <span>04</span>
              <div>
                <strong>Send a production brief</strong>
                <p>
                  Open an episode, copy its ChatGPT handoff, and have your
                  companion pull the brief and report real outputs back here.
                </p>
              </div>
            </li>
          </ol>
        </div>
      </details>
    </section>
  );
}

export function GoogleFlowSection() {
  return (
    <section className="settings-section" id="google-flow-setup">
      <SectionHeading
        title="Google Flow / Veo"
        info="Use copyable scene prompt packs in your authorized Google Flow session, or enable an optional server-side GEMINI_API_KEY for POST /api/ai/veo."
      />
      <div className="button-row">
        <a
          className="button accent-button"
          href="https://flow.google"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open Google Flow <ExternalLink size={15} aria-hidden="true" />
        </a>
        <a
          className="text-link"
          href="https://ai.google.dev/gemini-api/docs/video"
          target="_blank"
          rel="noopener noreferrer"
        >
          Veo API docs <ArrowRight size={14} aria-hidden="true" />
        </a>
      </div>

      <details className="sf-details">
        <summary>Setup &amp; session boundary</summary>
        <div className="sf-details-body">
          <p className="field-hint">
            Consumer Google subscriptions do not include free programmatic
            video API quotas. Videlity never embeds Flow, scrapes Google
            cookies, or bypasses login gates.
          </p>
          <ol className="setup-steps">
            <li>
              <span>01</span>
              <div>
                <strong>Build a Flow / Veo prompt pack</strong>
                <p>
                  Open an episode → <strong>Dreamina prompts</strong> →{" "}
                  <strong>AI Scenes &amp; Google Flow / Veo Takes</strong>,
                  choose <code>Google Flow / Veo</code> per scene, and copy the
                  prompt pack.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Generate in your authorized Flow session</strong>
                <p>
                  Run shots in Google Flow using your own Google credits, save
                  resulting MP4s into <code>episodes/&lt;id&gt;/takes/</code>,
                  and log takes in Videlity to pick a winner.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Optional server-side GEMINI_API_KEY</strong>
                <p>
                  When a billed <code>GEMINI_API_KEY</code> is set on the
                  server (never in client storage),{" "}
                  <code>POST /api/ai/veo</code> becomes available per AI scene.
                </p>
              </div>
            </li>
          </ol>
        </div>
      </details>
    </section>
  );
}

export function GoogleFlowMusicSection() {
  return (
    <section className="settings-section" id="google-flow-music-setup">
      <SectionHeading
        title="Google Flow Music / Lyria"
        info="Generate music beds and hooks in your authorized Google Flow Music session (flowmusic.google), or enable an optional server-side GEMINI_API_KEY for POST /api/ai/lyria."
      />
      <div className="button-row">
        <a
          className="button accent-button"
          href="https://flowmusic.google"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open Google Flow Music <ExternalLink size={15} aria-hidden="true" />
        </a>
        <a
          className="text-link"
          href="https://ai.google.dev/gemini-api/docs/music-generation"
          target="_blank"
          rel="noopener noreferrer"
        >
          Lyria API docs <ArrowRight size={14} aria-hidden="true" />
        </a>
      </div>

      <details className="sf-details">
        <summary>Setup &amp; session boundary</summary>
        <div className="sf-details-body">
          <p className="field-hint">
            Videlity never embeds Google Flow Music, scrapes cookies, or
            bypasses sign-in gates. Use the copyable prompt pack inside your own
            Google session or configure a billed server-side{" "}
            <code>GEMINI_API_KEY</code> for <code>POST /api/ai/lyria</code>.
          </p>
          <ol className="setup-steps">
            <li>
              <span>01</span>
              <div>
                <strong>Plan music cues in the episode studio</strong>
                <p>
                  Open an episode → <strong>Dreamina prompts</strong> →{" "}
                  <strong>Google Flow Music / Lyria</strong>, add cues, and copy
                  the music prompt pack.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <strong>Generate &amp; save exported audio</strong>
                <p>
                  Run cues in Google Flow Music, save MP3/WAV exports into{" "}
                  <code>episodes/&lt;id&gt;/music/</code> (or upload to
                  Resources), and send cues to your Rough cut audio track.
                </p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <strong>Optional server-side GEMINI_API_KEY</strong>
                <p>
                  When a paid <code>GEMINI_API_KEY</code> is set on the server,{" "}
                  <code>POST /api/ai/lyria</code> calls Lyria models on{" "}
                  <code>v1beta</code> for direct audio preview generation.
                </p>
              </div>
            </li>
          </ol>
        </div>
      </details>
    </section>
  );
}

export function HybridDaemonSection({
  daemon,
  syncStatus,
  revision,
  dirty,
  isSaving,
  pairDaemon,
  disconnectDaemon,
  syncNow,
  notify,
}: {
  daemon?: DaemonState;
  syncStatus?: SyncStatus;
  revision?: number;
  dirty: boolean;
  isSaving: boolean;
  pairDaemon?: (url: string, token: string) => Promise<void>;
  disconnectDaemon?: () => void;
  syncNow?: () => Promise<void>;
  notify: Notify;
}) {
  const [daemonUrl, setDaemonUrl] = useState(
    () => daemon?.url || "http://127.0.0.1:47821",
  );
  const [pairingToken, setPairingToken] = useState("");
  const [pairingBusy, setPairingBusy] = useState(false);
  const [daemonFormError, setDaemonFormError] = useState("");
  const [syncingNow, setSyncingNow] = useState(false);

  const resolvedSync = syncStatus ?? "synced";

  return (
    <section className="settings-section" id="hybrid-daemon-setup">
      <SectionHeading
        title="Local daemon & cloud sync"
        info="Keep drafts synced with OPFS/IndexedDB and pair your loopback daemon (127.0.0.1) for >100 MB media, FFmpeg proxies, and CapCut bundles."
      />
      <div className="daemon-status-strip">
        <div className="daemon-status-pills">
          <span className={`sync-pill sync-${resolvedSync}`}>
            <i aria-hidden="true" />
            {SYNC_STATUS_LABELS[resolvedSync]}
          </span>
          <span
            className={`sync-pill ${daemon?.connected ? "daemon-pill" : "sync-offline"}`}
          >
            <i aria-hidden="true" />
            {daemon?.connected ? "Daemon ready" : "Daemon disconnected"}
          </span>
          <span className="muted tabular-nums">Revision {revision ?? 0}</span>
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
            <RefreshCw size={14} aria-hidden="true" />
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
            hint="Kept in memory for this session only; never persisted to browser storage."
          />
        </div>
        {(daemonFormError || daemon?.error) && (
          <ErrorMessage error={daemonFormError || daemon?.error || ""} />
        )}
        <div className="button-row">
          {typeof pairDaemon === "function" && (
            <Button type="submit" variant="secondary" isDisabled={pairingBusy}>
              <Server size={15} aria-hidden="true" />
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
        <HardDrive size={12} aria-hidden="true" /> The daemon never receives
        Supabase secret keys, Google OAuth refresh tokens, or ChatGPT cookies.
      </p>
    </section>
  );
}

export function BackupSection({
  workspace,
  channel,
  dirty,
  importing,
  isSaving,
  importInput,
  onImportFile,
}: {
  workspace: Workspace;
  channel: ChannelProfile;
  dirty: boolean;
  importing: boolean;
  isSaving: boolean;
  importInput: RefObject<HTMLInputElement | null>;
  onImportFile: (file?: File) => void;
}) {
  return (
    <section className="settings-section">
      <SectionHeading
        title="Workspace backup"
        info="Export or restore the workspace records you own as versioned JSON. Stored media files and production history are separate."
      />
      <div className="backup-cards">
        <div>
          <Download size={22} aria-hidden="true" />
          <h3>Export workspace</h3>
          <p>
            Channel, characters, ideas, resources, and templates as a versioned
            JSON backup.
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
            <Download size={15} aria-hidden="true" /> Export JSON
          </Button>
        </div>
        <div>
          <FileUp size={22} aria-hidden="true" />
          <h3>Restore from a backup</h3>
          <p>
            Validate and replace workspace records. Stored media files and
            production history are separate.
          </p>
          <input
            ref={importInput}
            className="visually-hidden"
            aria-label="Choose workspace backup"
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              onImportFile(event.target.files?.[0]);
            }}
          />
          <Button
            variant="secondary"
            onPress={() => importInput.current?.click()}
            isDisabled={importing || isSaving}
          >
            <Upload size={15} aria-hidden="true" />
            {importing ? "Checking backup…" : "Import JSON"}
          </Button>
        </div>
      </div>
      <p className="field-hint">
        Backups contain private creative notes. Resource references exclude file
        bytes, and backups include saved records rather than unsaved profile
        edits.
      </p>
      {dirty && (
        <Button
          variant="ghost"
          onPress={() => downloadJson(channel, "videlity-channel-draft.json")}
        >
          <Download size={15} aria-hidden="true" /> Export unsaved profile draft
        </Button>
      )}
    </section>
  );
}

export function SettingsAside({
  syncStatus,
  daemon,
  hasUser,
  userEmail,
  revision,
  lastSaved,
  dirty,
  isSaving,
  onSignOut,
}: {
  syncStatus?: SyncStatus;
  daemon?: DaemonState;
  hasUser: boolean;
  userEmail?: string;
  revision?: number;
  lastSaved?: string | null;
  dirty: boolean;
  isSaving: boolean;
  onSignOut?: () => void;
}) {
  const resolvedSync = syncStatus ?? "synced";
  return (
    <aside className="settings-aside">
      <section className="account-card">
        <span className="toolkit-icon mint" aria-hidden="true">
          <ShieldCheck size={22} />
        </span>
        <h3>Workspace security</h3>
        <p>
          Protected by owner-only authentication and row-level Supabase access
          policies.
        </p>
        <dl>
          <div>
            <dt>Storage mode</dt>
            <dd>
              Hybrid local + Supabase cloud ({SYNC_STATUS_LABELS[resolvedSync]})
            </dd>
          </div>
          <div>
            <dt>Local daemon</dt>
            <dd>{daemon?.connected ? "Connected" : "Not paired"}</dd>
          </div>
          <div>
            <dt>Account</dt>
            <dd>{userEmail || "No cloud account"}</dd>
          </div>
          <div>
            <dt>Workspace revision</dt>
            <dd className="tabular-nums">{revision ?? 0}</dd>
          </div>
          <div>
            <dt>Last saved</dt>
            <dd className="tabular-nums">
              {lastSaved
                ? new Date(lastSaved).toLocaleTimeString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "No edits yet"}
            </dd>
          </div>
        </dl>
        {hasUser && onSignOut && (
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
              ) {
                return;
              }
              onSignOut();
            }}
          >
            Sign out
          </Button>
        )}
      </section>
    </aside>
  );
}
