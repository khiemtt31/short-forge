"use client";

import { createClient } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MAX_PRODUCTION_BRIEF_LENGTH,
  buildCapCutManifest,
  buildProductionBrief,
  notificationSchema,
  productionReadiness,
  productionRunSchema,
  runResultSchema,
  safeUrlSchema,
  workspaceSchema,
  type Episode,
  type ProductionRun,
  type Resource,
  type RunResult,
  type Workspace,
  type WorkspaceEnvelope,
  type WorkspaceNotification,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";
import {
  cancelDaemonJob,
  checkDaemonHealth,
  exportDaemonCapCutPackage,
  fetchDaemonMediaBlobUrl,
  getDaemonJobStatus,
  indexDaemonMedia,
  listDaemonMedia,
  normalizeDaemonUrl,
  startDaemonProxyJob,
  startDaemonRoughCutJob,
  writeDaemonWorkspace,
  type CapCutExportResult,
  type DaemonJob,
  type DaemonMediaFile,
  type DaemonMediaInfo,
} from "./daemon-client";
import { readLocalWorkspace, writeLocalWorkspace } from "./opfs-store";

type User = { id: string; email: string };
export type SyncStatus =
  | "synced"
  | "local_ahead"
  | "remote_ahead"
  | "conflict"
  | "offline";
export type ConflictState = {
  local: Workspace;
  remote: Workspace;
  remoteRevision: number;
  baseRevision: number;
};
export type DaemonState = {
  connected: boolean;
  url: string;
  rootDir: string | null;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  hasToken: boolean;
  error: string | null;
};

type Studio = {
  workspace: Workspace;
  runs: ProductionRun[];
  notifications: WorkspaceNotification[];
  mode: "cloud";
  syncStatus: SyncStatus;
  conflict: ConflictState | null;
  conflictVersion: number;
  daemon: DaemonState;
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  user: User | null;
  configured: boolean;
  revision: number;
  lastSaved: string | null;
  updateWorkspace: (next: Workspace) => Promise<void>;
  resolveConflict: (
    merged: Workspace,
    strategy: "use_merged" | "take_remote",
  ) => Promise<void>;
  dismissConflict: () => void;
  syncNow: () => Promise<void>;
  pairDaemon: (url: string, token: string) => Promise<void>;
  disconnectDaemon: () => void;
  listLocalMedia: () => Promise<DaemonMediaFile[]>;
  indexLocalMedia: (relativePath: string) => Promise<DaemonMediaInfo>;
  fetchLocalMediaBlobUrl: (
    relativePath: string,
    signal?: AbortSignal,
  ) => Promise<string>;
  startProxyJob: (
    relativePath: string,
    episodeId: string,
  ) => Promise<DaemonJob>;
  startRoughCutJob: (
    episodeId: string,
    clips: {
      relativePath: string;
      track?: "video" | "overlay" | "audio";
      inMs: number;
      outMs: number;
      volume?: number;
    }[],
    outputName: string,
  ) => Promise<DaemonJob>;
  getDaemonJob: (jobId: string) => Promise<DaemonJob>;
  cancelDaemonJob: (jobId: string) => Promise<void>;
  exportCapCutToDaemon: (episode: Episode) => Promise<CapCutExportResult>;
  queueRun: (episodeId: string) => Promise<ProductionRun>;
  cancelRun: (id: string) => Promise<void>;
  completeRun: (id: string, result: RunResult) => Promise<void>;
  markNotificationsRead: (ids: string[]) => Promise<void>;
  refresh: () => Promise<void>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  uploadFile: (
    file: File,
  ) => Promise<{
    path: string;
    filename: string;
    mimeType: string;
    size: number;
  }>;
  resolveResourceUrl: (
    resource: Resource,
    signal?: AbortSignal,
  ) => Promise<string>;
  clearError: () => void;
  deleteStoredFile: (path: string) => Promise<void>;
};
const StudioContext = createContext<Studio | null>(null);

export class StudioError extends Error {
  constructor(
    message: string,
    public status = 0,
    public code?: string,
  ) {
    super(message);
    this.name = "StudioError";
  }
}

async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    cache: "no-store",
    credentials: "same-origin",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new StudioError(
      response.status === 409 &&
        (!payload.code || payload.code === "WORKSPACE_CONFLICT")
        ? "This workspace changed in another tab or session. Your edits are still here. Export them or copy them before refreshing, then reapply your changes."
        : payload.error || "The studio could not reach the server. Try again.",
      response.status,
      typeof payload.code === "string" ? payload.code : undefined,
    );
  return payload as T;
}

function browserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw new StudioError(
      "Configure Supabase before uploading or connecting live updates.",
    );
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

const DEFAULT_DAEMON_URL = "http://127.0.0.1:47821";

export function StudioProvider({
  children,
}: {
  children: ReactNode;
}) {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  const mode = "cloud" as const;
  const [workspace, setWorkspace] = useState<Workspace>(() =>
    createWorkspace(),
  );
  const [runs, setRuns] = useState<ProductionRun[]>([]);
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>(
    [],
  );
  const [user, setUser] = useState<User | null>(null);
  const [revision, setRevision] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("synced");
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [conflictVersion, setConflictVersion] = useState(0);
  const [daemon, setDaemon] = useState<DaemonState>({
    connected: false,
    url: DEFAULT_DAEMON_URL,
    rootDir: null,
    ffmpegAvailable: false,
    ffprobeAvailable: false,
    hasToken: false,
    error: null,
  });
  // Pairing token stays strictly in memory (never localStorage or logs).
  const daemonAuthRef = useRef<{ url: string; token: string }>({
    url: DEFAULT_DAEMON_URL,
    token: "",
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const busy = useRef(false);
  const current = useRef({
    workspace,
    runs,
    notifications,
    revision,
    syncStatus,
    conflict,
    user,
  });
  useEffect(() => {
    current.current = {
      workspace,
      runs,
      notifications,
      revision,
      syncStatus,
      conflict,
      user,
    };
  }, [workspace, runs, notifications, revision, syncStatus, conflict, user]);

  const persistLocalMirror = useCallback(
    async (
      userId: string,
      state: Workspace,
      baseRevision: number,
      dirtyLocal: boolean,
    ) => {
      await writeLocalWorkspace({
        userId,
        state,
        baseRevision,
        dirtyLocal,
        updatedAt: new Date().toISOString(),
      });
      if (daemonAuthRef.current.token) {
        try {
          await writeDaemonWorkspace(
            daemonAuthRef.current.url,
            daemonAuthRef.current.token,
            { state, baseRevision, dirtyLocal },
          );
        } catch {
          /* Local daemon mirror is best-effort while paired. */
        }
      }
    },
    [],
  );

  const receiveEnvelope = useCallback(
    (envelope: WorkspaceEnvelope, includeWorkspace: boolean) => {
      if (includeWorkspace) {
        const state = workspaceSchema.parse(envelope.state);
        current.current.workspace = state;
        current.current.revision = envelope.revision;
        setWorkspace(state);
        setRevision(envelope.revision);
      }
      const nextRuns = productionRunSchema.array().parse(envelope.runs);
      const nextNotifications = notificationSchema
        .array()
        .parse(envelope.notifications);
      current.current.runs = nextRuns;
      current.current.notifications = nextNotifications;
      current.current.user = envelope.user;
      setRuns(nextRuns);
      setNotifications(nextNotifications);
      setUser(envelope.user);
    },
    [],
  );

  const refresh = useCallback(async () => {
    try {
      const envelope = await api<WorkspaceEnvelope>("/api/workspace");
      const remote = workspaceSchema.parse(envelope.state);

      if (current.current.syncStatus === "conflict") {
        receiveEnvelope(envelope, false);
        setConflict({
          local: current.current.conflict?.local ?? current.current.workspace,
          remote,
          remoteRevision: envelope.revision,
          baseRevision:
            current.current.conflict?.baseRevision ?? current.current.revision,
        });
        setSyncStatus("conflict");
        return;
      }

      if (current.current.syncStatus === "local_ahead") {
        receiveEnvelope(envelope, false);
        if (envelope.revision !== current.current.revision) {
          setConflict({
            local: current.current.workspace,
            remote,
            remoteRevision: envelope.revision,
            baseRevision: current.current.revision,
          });
          setSyncStatus("conflict");
        } else {
          setError(
            "Local offline edits are ahead of Supabase. Use Sync now to upload them.",
          );
        }
        return;
      }

      receiveEnvelope(envelope, true);
      setSyncStatus("synced");
      setConflict(null);
      await persistLocalMirror(
        envelope.user.id,
        remote,
        envelope.revision,
        false,
      );
      setError(null);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Refresh failed.";
      setError(message);
      throw cause;
    }
  }, [persistLocalMirror, receiveEnvelope]);

  useEffect(() => {
    let disposed = false;
    async function initialize() {
      try {
        const auth = await api<{
          configured: boolean;
          user: User | null;
          error?: string;
        }>("/api/auth");
        if (auth.user) {
          try {
            const envelope = await api<WorkspaceEnvelope>("/api/workspace");
            if (disposed) return;
            const localRecord = await readLocalWorkspace(auth.user.id);
            if (localRecord?.dirtyLocal) {
              if (localRecord.baseRevision === envelope.revision) {
                receiveEnvelope(envelope, false);
                current.current.workspace = localRecord.state;
                current.current.revision = envelope.revision;
                current.current.syncStatus = "local_ahead";
                setWorkspace(localRecord.state);
                setRevision(envelope.revision);
                setSyncStatus("local_ahead");
              } else {
                const remote = workspaceSchema.parse(envelope.state);
                receiveEnvelope(envelope, true);
                current.current.syncStatus = "conflict";
                setSyncStatus("conflict");
                setConflict({
                  local: localRecord.state,
                  remote,
                  remoteRevision: envelope.revision,
                  baseRevision: localRecord.baseRevision,
                });
              }
            } else {
              receiveEnvelope(envelope, true);
              current.current.syncStatus = "synced";
              setSyncStatus("synced");
              await writeLocalWorkspace({
                userId: auth.user.id,
                state: workspaceSchema.parse(envelope.state),
                baseRevision: envelope.revision,
                dirtyLocal: false,
                updatedAt: new Date().toISOString(),
              });
            }
          } catch (workspaceCause) {
            if (disposed) return;
            if (
              workspaceCause instanceof StudioError &&
              [401, 403].includes(workspaceCause.status)
            ) {
              throw workspaceCause;
            }
            const localRecord = await readLocalWorkspace(auth.user.id);
            if (localRecord) {
              current.current.workspace = localRecord.state;
              current.current.revision = localRecord.baseRevision;
              current.current.user = auth.user;
              current.current.syncStatus = localRecord.dirtyLocal
                ? "local_ahead"
                : "offline";
              setWorkspace(localRecord.state);
              setRevision(localRecord.baseRevision);
              setUser(auth.user);
              setSyncStatus(
                localRecord.dirtyLocal ? "local_ahead" : "offline",
              );
              setError(
                "Working offline from your local hybrid store. Changes will sync when Supabase reconnects.",
              );
            } else {
              throw workspaceCause;
            }
          }
        } else if (!auth.configured && !disposed) {
          setError(
            auth.error ||
              "Configure Supabase and your approved Google account before using Videlity.",
          );
        }
      } catch (cause) {
        if (!disposed)
          setError(
            cause instanceof Error
              ? cause.message
              : "The studio could not load saved work.",
          );
      } finally {
        if (!disposed) setIsLoading(false);
      }
    }
    void initialize();
    return () => {
      disposed = true;
    };
  }, [receiveEnvelope]);

  useEffect(() => {
    if (mode !== "cloud" || !user) return;
    let disposed = false;
    const updateProduction = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const [runData, notificationData] = await Promise.all([
          api<{ runs: ProductionRun[] }>("/api/runs"),
          api<{ notifications: WorkspaceNotification[] }>("/api/notifications"),
        ]);
        if (!disposed) {
          const nextRuns = productionRunSchema.array().parse(runData.runs);
          const nextNotifications = notificationSchema
            .array()
            .parse(notificationData.notifications);
          current.current.runs = nextRuns;
          current.current.notifications = nextNotifications;
          setRuns(nextRuns);
          setNotifications(nextNotifications);
        }
      } catch (cause) {
        if (
          !disposed &&
          cause instanceof StudioError &&
          [401, 403].includes(cause.status)
        ) {
          setUser(null);
          setWorkspace(createWorkspace());
          setRuns([]);
          setNotifications([]);
          setError(
            "Your session ended. Sign in again to resume your private studio.",
          );
        }
      }
    };
    const timer = window.setInterval(() => {
      void updateProduction();
    }, 15000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void updateProduction();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
    };
  }, [mode, user]);

  const mutate = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T> => {
      if (busy.current)
        throw new StudioError(
          "A save is already in progress. Please wait a moment.",
        );
      busy.current = true;
      setIsSaving(true);
      setError(null);
      try {
        return await operation();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "The change could not be saved.",
        );
        throw cause;
      } finally {
        busy.current = false;
        setIsSaving(false);
      }
    },
    [],
  );

  const updateWorkspace = useCallback(
    (next: Workspace) =>
      mutate(async () => {
        const validated = workspaceSchema.safeParse(next);
        if (!validated.success)
          throw new StudioError(
            validated.error.issues
              .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
              .slice(0, 4)
              .join(" "),
          );
        if (
          new TextEncoder().encode(JSON.stringify(validated.data)).byteLength >
          1900000
        )
          throw new StudioError(
            "The workspace is too large. Store files as assets instead of embedding data in notes.",
          );
        const activeEpisodeIds = new Set(
          current.current.runs
            .filter((run) => ["queued", "in_progress"].includes(run.status))
            .map((run) => run.episodeId),
        );
        if (
          current.current.workspace.episodes.some(
            (episode) =>
              activeEpisodeIds.has(episode.id) &&
              !next.episodes.some((item) => item.id === episode.id),
          )
        )
          throw new StudioError(
            "Cancel the episode's active production run before deleting it.",
          );

        const activeUser = current.current.user;

        try {
          const response = await api<{ revision: number }>("/api/workspace", {
            method: "PUT",
            body: JSON.stringify({
              state: validated.data,
              expectedRevision: current.current.revision,
            }),
          });
          const nextRevision = response.revision;
          setLastSaved(new Date().toISOString());
          current.current.workspace = validated.data;
          current.current.revision = nextRevision;
          current.current.syncStatus = "synced";
          setWorkspace(validated.data);
          setRevision(nextRevision);
          setSyncStatus("synced");
          setConflict(null);
          if (activeUser) {
            await persistLocalMirror(
              activeUser.id,
              validated.data,
              nextRevision,
              false,
            );
          }
        } catch (cause) {
          const isVersionConflict =
            cause instanceof StudioError &&
            cause.status === 409 &&
            (!cause.code || cause.code === "WORKSPACE_CONFLICT");
          if (isVersionConflict) {
            let remote = current.current.workspace;
            let remoteRevision = current.current.revision;
            try {
              const latest = await api<WorkspaceEnvelope>("/api/workspace");
              remote = workspaceSchema.parse(latest.state);
              remoteRevision = latest.revision;
            } catch {
              /* Fall back to last known remote snapshot if fetch fails. */
            }
            if (activeUser) {
              await persistLocalMirror(
                activeUser.id,
                validated.data,
                current.current.revision,
                true,
              );
            }
            current.current.syncStatus = "conflict";
            setSyncStatus("conflict");
            setConflict({
              local: validated.data,
              remote,
              remoteRevision,
              baseRevision: current.current.revision,
            });
            throw cause;
          }
          const isOfflineOutage =
            !(cause instanceof StudioError) ||
            cause.status === 503 ||
            cause.status === 0;
          if (isOfflineOutage && activeUser) {
            await persistLocalMirror(
              activeUser.id,
              validated.data,
              current.current.revision,
              true,
            );
            current.current.workspace = validated.data;
            current.current.syncStatus = "local_ahead";
            setWorkspace(validated.data);
            setSyncStatus("local_ahead");
            setLastSaved(new Date().toISOString());
            return;
          }
          throw cause;
        }
      }),
    [mutate, persistLocalMirror],
  );

  const resolveConflict = useCallback(
    (merged: Workspace, strategy: "use_merged" | "take_remote") =>
      mutate(async () => {
        const activeConflict = current.current.conflict;
        if (!activeConflict) return;
        const target =
          strategy === "take_remote" ? activeConflict.remote : merged;
        const parsed = workspaceSchema.parse(target);
        const activeUser = current.current.user;
        if (strategy === "take_remote") {
          current.current.workspace = parsed;
          current.current.revision = activeConflict.remoteRevision;
          current.current.syncStatus = "synced";
          current.current.conflict = null;
          setWorkspace(parsed);
          setRevision(activeConflict.remoteRevision);
          setSyncStatus("synced");
          setConflict(null);
          setConflictVersion((value) => value + 1);
          if (activeUser) {
            await persistLocalMirror(
              activeUser.id,
              parsed,
              activeConflict.remoteRevision,
              false,
            );
          }
          return;
        }
        try {
          const response = await api<{ revision: number }>("/api/workspace", {
            method: "PUT",
            body: JSON.stringify({
              state: parsed,
              expectedRevision: activeConflict.remoteRevision,
            }),
          });
          current.current.workspace = parsed;
          current.current.revision = response.revision;
          current.current.syncStatus = "synced";
          current.current.conflict = null;
          setWorkspace(parsed);
          setRevision(response.revision);
          setSyncStatus("synced");
          setConflict(null);
          setConflictVersion((value) => value + 1);
          setLastSaved(new Date().toISOString());
          if (activeUser) {
            await persistLocalMirror(
              activeUser.id,
              parsed,
              response.revision,
              false,
            );
          }
        } catch (cause) {
          const isVersionConflict =
            cause instanceof StudioError &&
            cause.status === 409 &&
            (!cause.code || cause.code === "WORKSPACE_CONFLICT");
          if (isVersionConflict) {
            let remote = activeConflict.remote;
            let remoteRevision = activeConflict.remoteRevision;
            try {
              const latest = await api<WorkspaceEnvelope>("/api/workspace");
              remote = workspaceSchema.parse(latest.state);
              remoteRevision = latest.revision;
            } catch {
              /* Retain existing remote snapshot if refresh fails. */
            }
            const refreshedConflict = {
              local: parsed,
              remote,
              remoteRevision,
              baseRevision: activeConflict.baseRevision,
            };
            current.current.conflict = refreshedConflict;
            setConflict(refreshedConflict);
            throw new StudioError(
              "Cloud workspace changed again while merging. Review the refreshed Cloud/MCP diff and apply again.",
              409,
              "WORKSPACE_CONFLICT",
            );
          }
          throw cause;
        }
      }),
    [mutate, persistLocalMirror],
  );

  const dismissConflict = useCallback(() => {
    setConflict(null);
  }, []);

  const syncNow = useCallback(async () => {
    if (current.current.syncStatus === "local_ahead") {
      await updateWorkspace(current.current.workspace);
      return;
    }
    await refresh();
  }, [refresh, updateWorkspace]);

  const pairDaemon = useCallback(async (url: string, token: string) => {
    const normalized = normalizeDaemonUrl(url);
    const trimmed = token.trim();
    if (!trimmed) {
      throw new StudioError("Paste the pairing token printed by your Local Companion Daemon.");
    }
    try {
      const health = await checkDaemonHealth(normalized, trimmed);
      daemonAuthRef.current = { url: normalized, token: trimmed };
      setDaemon({
        connected: Boolean(health.ok),
        url: normalized,
        rootDir: health.rootDir,
        ffmpegAvailable: Boolean(health.ffmpegAvailable),
        ffprobeAvailable: Boolean(health.ffprobeAvailable),
        hasToken: true,
        error: null,
      });
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Could not reach Local Companion Daemon.";
      setDaemon((prev) => ({
        ...prev,
        connected: false,
        url: normalized,
        error: message,
      }));
      throw new StudioError(message);
    }
  }, []);

  const disconnectDaemon = useCallback(() => {
    daemonAuthRef.current = { url: DEFAULT_DAEMON_URL, token: "" };
    setDaemon({
      connected: false,
      url: DEFAULT_DAEMON_URL,
      rootDir: null,
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      hasToken: false,
      error: null,
    });
  }, []);

  const requirePairedDaemon = useCallback(() => {
    if (!daemonAuthRef.current.token) {
      throw new StudioError(
        "Connect your Local Companion Daemon in Channel & settings first.",
      );
    }
    return daemonAuthRef.current;
  }, []);

  const listLocalMedia = useCallback(async () => {
    const { url, token } = requirePairedDaemon();
    return listDaemonMedia(url, token);
  }, [requirePairedDaemon]);

  const indexLocalMedia = useCallback(
    async (relativePath: string) => {
      const { url, token } = requirePairedDaemon();
      return indexDaemonMedia(url, token, relativePath);
    },
    [requirePairedDaemon],
  );

  const fetchLocalMediaBlobUrl = useCallback(
    async (relativePath: string, signal?: AbortSignal) => {
      const { url, token } = requirePairedDaemon();
      return fetchDaemonMediaBlobUrl(url, token, relativePath, signal);
    },
    [requirePairedDaemon],
  );

  const startProxyJob = useCallback(
    async (relativePath: string, episodeId: string) => {
      const { url, token } = requirePairedDaemon();
      return startDaemonProxyJob(url, token, relativePath, episodeId);
    },
    [requirePairedDaemon],
  );

  const startRoughCutJob = useCallback(
    async (
      episodeId: string,
      clips: {
        relativePath: string;
        track?: "video" | "overlay" | "audio";
        inMs: number;
        outMs: number;
        volume?: number;
      }[],
      outputName: string,
    ) => {
      const { url, token } = requirePairedDaemon();
      return startDaemonRoughCutJob(url, token, {
        episodeId,
        clips,
        outputName,
      });
    },
    [requirePairedDaemon],
  );

  const getDaemonJob = useCallback(
    async (jobId: string) => {
      const { url, token } = requirePairedDaemon();
      return getDaemonJobStatus(url, token, jobId);
    },
    [requirePairedDaemon],
  );

  const cancelDaemonJobAction = useCallback(
    async (jobId: string) => {
      const { url, token } = requirePairedDaemon();
      await cancelDaemonJob(url, token, jobId);
    },
    [requirePairedDaemon],
  );

  const exportCapCutToDaemon = useCallback(
    async (episode: Episode) => {
      const { url, token } = requirePairedDaemon();
      const manifest = buildCapCutManifest(episode, current.current.workspace);
      return exportDaemonCapCutPackage(url, token, episode.id, manifest);
    },
    [requirePairedDaemon],
  );

  const queueRun = useCallback(
    (episodeId: string) =>
      mutate(async () => {
        const episode = current.current.workspace.episodes.find(
          (item) => item.id === episodeId,
        );
        if (!episode)
          throw new StudioError(
            "Save this episode before starting production.",
          );
        const blockers = productionReadiness(
          episode,
          current.current.workspace,
        );
        if (blockers.length) throw new StudioError(blockers.join(" "));
        if (
          current.current.runs.some(
            (run) =>
              run.episodeId === episodeId &&
              ["queued", "in_progress"].includes(run.status),
          )
        )
          throw new StudioError(
            "This episode already has an active production run.",
          );
        const brief = buildProductionBrief(episode, current.current.workspace);
        if (brief.length > MAX_PRODUCTION_BRIEF_LENGTH)
          throw new StudioError(
            "This production brief is too large. Shorten the episode or linked resource notes.",
          );
        const run = (
          await api<{ run: ProductionRun }>("/api/runs", {
            method: "POST",
            body: JSON.stringify({ episodeId }),
          })
        ).run;
        current.current.runs = [run, ...current.current.runs];
        setRuns(current.current.runs);
        return run;
      }),
    [mutate],
  );

  const cancelRun = useCallback(
    (id: string) =>
      mutate(async () => {
        const run = current.current.runs.find((item) => item.id === id);
        if (!run || !["queued", "in_progress"].includes(run.status))
          throw new StudioError(
            "Only an active production run can be cancelled.",
          );
        const cancelled = (
          await api<{ run: ProductionRun }>(`/api/runs/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ action: "cancel" }),
          })
        ).run;
        const nextRuns = current.current.runs.map((item) =>
          item.id === id ? cancelled : item,
        );
        current.current.runs = nextRuns;
        setRuns(nextRuns);
      }),
    [mutate],
  );

  const completeRun = useCallback(
    (id: string, result: RunResult) =>
      mutate(async () => {
        const validated = runResultSchema.parse(result);
        const run = current.current.runs.find((item) => item.id === id);
        if (!run || !["queued", "in_progress"].includes(run.status))
          throw new StudioError(
            "Only an active production run can accept results.",
          );
        const completed = (
          await api<{ run: ProductionRun }>(`/api/runs/${id}`, {
            method: "PATCH",
            body: JSON.stringify({ action: "complete", result: validated }),
          })
        ).run;
        const nextRuns = current.current.runs.map((item) =>
          item.id === id ? completed : item,
        );
        current.current.runs = nextRuns;
        setRuns(nextRuns);
        setNotifications(current.current.notifications);
      }),
    [mutate],
  );

  const markNotificationsRead = useCallback(
    (ids: string[]) =>
      mutate(async () => {
        await api("/api/notifications", {
          method: "PATCH",
          body: JSON.stringify({ ids }),
        });
        const nextNotifications = current.current.notifications.map((item) =>
          ids.includes(item.id) ? { ...item, read: true } : item,
        );
        current.current.notifications = nextNotifications;
        setNotifications(nextNotifications);
      }),
    [mutate],
  );

  const signIn = useCallback(async () => {
    try {
      const { url } = await api<{ url: string }>("/api/auth/sign-in", {
        method: "POST",
        body: JSON.stringify({ next: "/" }),
      });
      window.location.assign(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
      throw cause;
    }
  }, []);
  const signOut = useCallback(async () => {
    await api("/api/auth/sign-out", { method: "POST" });
    daemonAuthRef.current = { url: DEFAULT_DAEMON_URL, token: "" };
    setDaemon({
      connected: false,
      url: DEFAULT_DAEMON_URL,
      rootDir: null,
      ffmpegAvailable: false,
      ffprobeAvailable: false,
      hasToken: false,
      error: null,
    });
    setUser(null);
    setWorkspace(createWorkspace());
    setRuns([]);
    setNotifications([]);
    setRevision(0);
    setSyncStatus("synced");
    setConflict(null);
    setLastSaved(null);
  }, []);
  const uploadFile = useCallback(
    async (file: File) => {
      const { path, token } = await api<{
        path: string;
        token: string;
        signedUrl: string;
      }>("/api/assets", {
        method: "POST",
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
        }),
      });
      const { error: uploadError } = await browserSupabase()
        .storage.from("shortforge-assets")
        .uploadToSignedUrl(path, token, file, {
          contentType: file.type || "application/octet-stream",
        });
      if (uploadError) throw new StudioError(uploadError.message);
      return {
        path,
        filename: file.name,
        mimeType: file.type || "application/octet-stream",
        size: file.size,
      };
    },
    [],
  );
  const resolveResourceUrl = useCallback(
    async (resource: Resource, signal?: AbortSignal) => {
      if (resource.storagePath)
        return (
          await api<{ url: string }>(
            `/api/assets?path=${encodeURIComponent(resource.storagePath)}`,
            { signal },
          )
        ).url;
      if (resource.localRelativePath) {
        return fetchLocalMediaBlobUrl(resource.localRelativePath, signal);
      }
      if (!resource.url)
        throw new StudioError("This resource contains notes only.");
      return safeUrlSchema.parse(resource.url);
    },
    [fetchLocalMediaBlobUrl],
  );

  const deleteStoredFile = useCallback(
    async (path: string) => {
      await api("/api/assets", {
        method: "DELETE",
        body: JSON.stringify({ path }),
      });
    },
    [],
  );

  return (
    <StudioContext.Provider
      value={{
        workspace,
        runs,
        notifications,
        mode,
        syncStatus,
        conflict,
        conflictVersion,
        daemon,
        isLoading,
        isSaving,
        error,
        user,
        configured,
        revision,
        lastSaved,
        updateWorkspace,
        resolveConflict,
        dismissConflict,
        syncNow,
        pairDaemon,
        disconnectDaemon,
        listLocalMedia,
        indexLocalMedia,
        fetchLocalMediaBlobUrl,
        startProxyJob,
        startRoughCutJob,
        getDaemonJob,
        cancelDaemonJob: cancelDaemonJobAction,
        exportCapCutToDaemon,
        queueRun,
        cancelRun,
        completeRun,
        markNotificationsRead,
        refresh,
        signIn,
        signOut,
        uploadFile,
        resolveResourceUrl,
        deleteStoredFile,
        clearError: () => setError(null),
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio(): Studio {
  const studio = useContext(StudioContext);
  if (!studio) throw new Error("useStudio must be used within StudioProvider.");
  return studio;
}
