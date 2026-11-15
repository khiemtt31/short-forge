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
  buildProductionBrief,
  notificationSchema,
  productionReadiness,
  productionRunSchema,
  runResultSchema,
  safeUrlSchema,
  workspaceSchema,
  type ProductionRun,
  type Resource,
  type RunResult,
  type Workspace,
  type WorkspaceEnvelope,
  type WorkspaceNotification,
} from "@/lib/domain";
import { createWorkspace } from "@/lib/seed";

type User = { id: string; email: string };
type Studio = {
  workspace: Workspace;
  runs: ProductionRun[];
  notifications: WorkspaceNotification[];
  mode: "cloud";
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  user: User | null;
  configured: boolean;
  revision: number;
  lastSaved: string | null;
  updateWorkspace: (next: Workspace) => Promise<void>;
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
  resolveResourceUrl: (resource: Resource) => Promise<string>;
  clearError: () => void;
  deleteStoredFile: (path: string) => Promise<void>;
};
const StudioContext = createContext<Studio | null>(null);

export class StudioError extends Error {
  constructor(
    message: string,
    public status = 0,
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
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const busy = useRef(false);
  const current = useRef({ workspace, runs, notifications, revision });
  useEffect(() => {
    current.current = { workspace, runs, notifications, revision };
  }, [workspace, runs, notifications, revision]);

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
      setRuns(nextRuns);
      setNotifications(nextNotifications);
      setUser(envelope.user);
    },
    [],
  );

  const refresh = useCallback(async () => {
    try {
      const envelope = await api<WorkspaceEnvelope>("/api/workspace");
      receiveEnvelope(envelope, true);
      setError(null);
    } catch (cause) {
      const message =
        cause instanceof Error ? cause.message : "Refresh failed.";
      setError(message);
      throw cause;
    }
  }, [receiveEnvelope]);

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
          const envelope = await api<WorkspaceEnvelope>("/api/workspace");
          if (!disposed) receiveEnvelope(envelope, true);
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
        setWorkspace(validated.data);
        setRevision(nextRevision);
      }),
    [mutate],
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
    setUser(null);
    setWorkspace(createWorkspace());
    setRuns([]);
    setNotifications([]);
    setRevision(0);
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
  const resolveResourceUrl = useCallback(async (resource: Resource) => {
    if (resource.storagePath)
      return (
        await api<{ url: string }>(
          `/api/assets?path=${encodeURIComponent(resource.storagePath)}`,
        )
      ).url;
    if (!resource.url)
      throw new StudioError("This resource contains notes only.");
    return safeUrlSchema.parse(resource.url);
  }, []);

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
        isLoading,
        isSaving,
        error,
        user,
        configured,
        revision,
        lastSaved,
        updateWorkspace,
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
