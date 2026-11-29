"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Clapperboard,
  Command,
  FlaskConical,
  FolderOpen,
  GitMerge,
  Layers,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Plus,
  Radio,
  RefreshCw,
  Server,
  Settings2,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  StudioProvider,
  useStudio,
  type ConflictState,
  type SyncStatus,
} from "@/lib/client/studio-provider";
import {
  createEpisode,
  videoFormats,
  videoFormatSettings,
  type Episode,
  type VideoFormat,
} from "@/lib/domain";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  Loading,
  SectionHeading,
  SelectField,
  Status,
  errorText,
  formatDuration,
  type Notify,
} from "./ui";
import { ConflictMergeDialog } from "./conflict-dialog";
import { EditHub } from "./edit-hub";
import { EpisodeEditor, Ideas } from "./episodes";
import { Characters, Resources, Templates } from "./library";
import { Production, Settings } from "./production-settings";

type View =
  | "overview"
  | "ideas"
  | "edit-hub"
  | "resources"
  | "characters"
  | "production"
  | "templates"
  | "settings";
const validViews = new Set<View>([
  "overview",
  "ideas",
  "edit-hub",
  "resources",
  "characters",
  "production",
  "templates",
  "settings",
]);
const syncLabels: Record<SyncStatus, string> = {
  synced: "Synced",
  local_ahead: "Local ahead",
  remote_ahead: "Remote ahead",
  conflict: "Conflict",
  offline: "Offline",
};
const navigation: {
  id: View;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
}[] = [
  {
    id: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    group: "WORKSPACE",
  },
  {
    id: "ideas",
    label: "Ideas & episodes",
    icon: Lightbulb,
    group: "WORKSPACE",
  },
  {
    id: "edit-hub",
    label: "Edit hub",
    icon: Layers,
    group: "WORKSPACE",
  },
  {
    id: "resources",
    label: "Resource library",
    icon: FolderOpen,
    group: "WORKSPACE",
  },
  {
    id: "characters",
    label: "Character bible",
    icon: Users,
    group: "WORKSPACE",
  },
  {
    id: "production",
    label: "Production",
    icon: Clapperboard,
    group: "CREATE",
  },
  { id: "templates", label: "Templates", icon: BookOpen, group: "CREATE" },
  {
    id: "settings",
    label: "Channel & settings",
    icon: Settings2,
    group: "STUDIO",
  },
];

function parseUrlRoute(episodes: Episode[]): {
  view: View;
  selectedId: string | null;
} {
  if (typeof window === "undefined") {
    return { view: "overview", selectedId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const episodeParam = params.get("episode");
  if (
    episodeParam &&
    episodes.some((episode) => episode.id === episodeParam)
  ) {
    return { view: "ideas", selectedId: episodeParam };
  }
  const viewParam = params.get("view");
  if (viewParam && validViews.has(viewParam as View)) {
    return { view: viewParam as View, selectedId: null };
  }
  return { view: "overview", selectedId: null };
}

export function Videlity() {
  return (
    <StudioProvider>
      <StudioApp />
    </StudioProvider>
  );
}

function StudioApp() {
  const studio = useStudio();
  const [view, setView] = useState<View>("overview");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hydratedForUser, setHydratedForUser] = useState<string | null>(null);
  const [dismissedConflict, setDismissedConflict] =
    useState<ConflictState | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const changeDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirty(value);
  };
  const episodesRef = useRef(studio.workspace.episodes);
  useEffect(() => {
    episodesRef.current = studio.workspace.episodes;
  }, [studio.workspace.episodes]);

  // Hydrate URL route once per authenticated user; never expose workspace params while signed out.
  const activeUserId =
    !studio.isLoading && studio.user ? studio.user.id : null;
  const routeHydrated =
    activeUserId !== null && hydratedForUser === activeUserId;
  if (activeUserId !== null && hydratedForUser !== activeUserId) {
    const initial = parseUrlRoute(studio.workspace.episodes);
    setView(initial.view);
    setSelectedId(initial.selectedId);
    setHydratedForUser(activeUserId);
  } else if (activeUserId === null && hydratedForUser !== null) {
    setHydratedForUser(null);
  }

  const conflictOpen = Boolean(
    studio.conflict && studio.conflict !== dismissedConflict,
  );

  const activeSelectedId =
    selectedId &&
    studio.workspace.episodes.some((episode) => episode.id === selectedId)
      ? selectedId
      : null;

  useEffect(() => {
    if (studio.isLoading || !studio.user || !routeHydrated) return;
    const params = new URLSearchParams(window.location.search);
    params.delete("auth_error");
    params.set("view", activeSelectedId ? "ideas" : view);
    if (activeSelectedId) {
      params.set("episode", activeSelectedId);
    } else {
      params.delete("episode");
    }
    const nextQuery = params.toString();
    const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ""}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [activeSelectedId, routeHydrated, studio.isLoading, studio.user, view]);

  useEffect(() => {
    if (studio.isLoading || !studio.user) return;
    const onPopState = () => {
      if (
        dirtyRef.current &&
        !window.confirm("You have unsaved changes. Leave without saving?")
      ) {
        const params = new URLSearchParams(window.location.search);
        params.set("view", activeSelectedId ? "ideas" : view);
        if (activeSelectedId) params.set("episode", activeSelectedId);
        else params.delete("episode");
        window.history.replaceState(
          null,
          "",
          `${window.location.pathname}?${params.toString()}`,
        );
        return;
      }
      changeDirty(false);
      const next = parseUrlRoute(episodesRef.current);
      setView(next.view);
      setSelectedId(next.selectedId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [activeSelectedId, studio.isLoading, studio.user, view]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileMenu) return;
    let active = true;
    const previous = document.activeElement as HTMLElement | null;
    const surface = document.querySelector<HTMLElement>(".sf-workspace");
    if (surface) surface.inert = true;
    const focusable = () =>
      Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),a[href],[tabindex="0"]',
        ) ?? [],
      ).filter((item) => item.getClientRects().length > 0);
    const focusDrawer = () => {
      if (!active || !sidebarRef.current) return;
      if (sidebarRef.current.contains(document.activeElement)) return;
      focusable()[0]?.focus();
    };
    focusDrawer();
    const frameId = window.requestAnimationFrame(focusDrawer);
    const timerId = window.setTimeout(focusDrawer, 40);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileMenu(false);
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      const first = elements[0];
      const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    const breakpoint = window.matchMedia("(max-width:760px)");
    const resize = () => {
      if (!breakpoint.matches) setMobileMenu(false);
    };
    document.addEventListener("keydown", keydown);
    breakpoint.addEventListener("change", resize);
    return () => {
      active = false;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      if (surface) surface.inert = false;
      document.removeEventListener("keydown", keydown);
      breakpoint.removeEventListener("change", resize);
      const restoreTarget =
        previous && previous !== document.body
          ? previous
          : surface?.querySelector<HTMLElement>('[aria-label="Open navigation"]');
      restoreTarget?.focus();
    };
  }, [mobileMenu]);
  const [newEpisode, setNewEpisode] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    kind: "success" | "error";
  } | null>(null);
  const notify: Notify = (message, kind = "success") => {
    setToast({ message, kind });
  };
  const navigate = (next: View) => {
    if (studio.isSaving) {
      notify(
        "Wait for the current save to finish before leaving this view.",
        "error",
      );
      return;
    }
    if (
      dirtyRef.current &&
      !window.confirm("You have unsaved changes. Leave without saving?")
    )
      return;
    changeDirty(false);
    setSelectedId(null);
    setView(next);
    setMobileMenu(false);
  };
  const openEpisode = (episode: Episode) => {
    if (studio.isSaving) {
      notify(
        "Wait for the current save to finish before opening another video.",
        "error",
      );
      return;
    }
    if (dirtyRef.current && !window.confirm("Leave your unsaved changes?")) return;
    changeDirty(false);
    setSelectedId(episode.id);
    setView("ideas");
  };
  const unread = studio.notifications.filter((item) => !item.read).length;
  const selected = studio.workspace.episodes.find(
    (episode) => episode.id === selectedId,
  );
  const busy = studio.isSaving;
  if (studio.isLoading)
    return (
      <div className="studio-loading">
        <Brand />
        <Loading />
      </div>
    );
  if (studio.mode === "cloud" && !studio.user)
    return (
      <Welcome
        configured={studio.configured}
        error={studio.error}
        signIn={studio.signIn}
      />
    );

  return (
    <MotionConfig reducedMotion="user">
      <div className="sf-studio">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {mobileMenu && (
          <button
            className="mobile-overlay"
            aria-label="Close navigation"
            onClick={() => setMobileMenu(false)}
          />
        )}
        <aside
          ref={sidebarRef}
          id="studio-navigation"
          className={`sf-sidebar ${mobileMenu ? "is-open" : ""}`}
          aria-label="Main navigation"
        >
          <div className="sidebar-brand">
            <Brand
              onNavigate={(event) => {
                event.preventDefault();
                navigate("overview");
              }}
            />
            <Button
              className="mobile-only"
              isIconOnly
              variant="ghost"
              aria-label="Close navigation"
              onPress={() => setMobileMenu(false)}
            >
              <X size={19} />
            </Button>
          </div>
          <div className="channel-switch">
            <div className="channel-avatar">
              op
              <span />
            </div>
            <div>
              <strong>{studio.workspace.channel.name}</strong>
              <span>Your creative workspace</span>
            </div>
            <ChevronRight size={15} />
          </div>
          <nav>
            {navigation.map((item, index) => (
              <div key={item.id}>
                {(index === 0 ||
                  item.group !== navigation[index - 1].group) && (
                  <span className="nav-group">{item.group}</span>
                )}
                <button
                  className={`nav-item ${view === item.id ? "active" : ""}`}
                  onClick={() => navigate(item.id)}
                  aria-current={view === item.id ? "page" : undefined}
                >
                  <item.icon size={18} strokeWidth={1.65} />
                  <span>{item.label}</span>
                  {item.id === "production" &&
                    studio.runs.some((run) =>
                      ["queued", "in_progress"].includes(run.status),
                    ) && <i className="live-dot" />}
                </button>
              </div>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="studio-note">
              <Sparkles size={18} />
              <strong>
                A little chaos.
                <br />A great story.
              </strong>
              <p>Your next good idea belongs here.</p>
            </div>
            <div className="account">
              <div className="account-avatar">
                {studio.user?.email.slice(0, 1).toUpperCase() || "Y"}
              </div>
              <div>
                <strong>Your personal studio</strong>
                <span>{studio.user?.email}</span>
              </div>
              {studio.user && (
                <Button
                  isIconOnly
                  variant="ghost"
                  aria-label="Sign out"
                  isDisabled={busy}
                  onPress={() => {
                    if (
                      dirty &&
                      !window.confirm(
                        "Leave your unsaved changes and sign out?",
                      )
                    )
                      return;
                    void studio
                      .signOut()
                      .then(() => {
                        changeDirty(false);
                        setView("overview");
                        setSelectedId(null);
                        setHydratedForUser(null);
                        setDismissedConflict(null);
                        if (typeof window !== "undefined") {
                          window.history.replaceState(
                            null,
                            "",
                            window.location.pathname,
                          );
                        }
                      })
                      .catch((error) => notify(errorText(error), "error"));
                  }}
                >
                  <LogOut size={16} />
                </Button>
              )}
            </div>
          </div>
        </aside>
        <div className="sf-workspace">
          <header className="sf-topbar">
            <div className="breadcrumb">
              <Button
                className="mobile-only"
                isIconOnly
                variant="ghost"
                aria-label="Open navigation"
                aria-expanded={mobileMenu}
                aria-controls="studio-navigation"
                onPress={() => setMobileMenu(true)}
              >
                <Menu size={20} />
              </Button>
              <span>Workspace</span>
              <ChevronRight size={13} />
              <strong>
                {selected
                  ? "Episode studio"
                  : navigation.find((item) => item.id === view)?.label}
              </strong>
            </div>
            <div className="topbar-actions">
              {studio.conflict || studio.syncStatus === "conflict" ? (
                <button
                  type="button"
                  className="sync-pill sync-conflict"
                  onClick={() => setDismissedConflict(null)}
                >
                  <i />
                  {syncLabels[studio.syncStatus]}
                </button>
              ) : (
                <span className={`sync-pill sync-${studio.syncStatus}`}>
                  <i />
                  {syncLabels[studio.syncStatus]}
                </span>
              )}
              {studio.daemon.connected && (
                <span className="sync-pill daemon-pill">
                  <Server size={12} />
                  Daemon ready
                </span>
              )}
              <span className={`save-indicator ${busy ? "saving" : ""}`}>
                <i />
                {busy ? "Saving…" : "Saved to your private workspace"}
              </span>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={busy || syncingNow}
                onPress={() => {
                  if (dirty) {
                    notify(
                      "Save your unsaved changes before syncing.",
                      "error",
                    );
                    return;
                  }
                  setSyncingNow(true);
                  void studio
                    .syncNow()
                    .then(() => notify("Workspace synced."))
                    .catch((error) => notify(errorText(error), "error"))
                    .finally(() => setSyncingNow(false));
                }}
              >
                <RefreshCw size={14} />
                {syncingNow ? "Syncing…" : "Sync now"}
              </Button>
              <Button
                variant="ghost"
                isIconOnly
                aria-label="Refresh workspace"
                isDisabled={busy}
                onPress={() => {
                  if (dirty) {
                    notify(
                      "Save your episode changes before refreshing.",
                      "error",
                    );
                    return;
                  }
                  void studio
                    .refresh()
                    .catch((error) => notify(errorText(error), "error"));
                }}
              >
                <RefreshCw size={17} />
              </Button>
              <Button
                variant="ghost"
                isIconOnly
                aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
                onPress={() => setShowNotifications(true)}
              >
                <Bell size={18} />
                {unread > 0 && <span className="notification-dot" />}
              </Button>
            </div>
          </header>
          {studio.conflict && !conflictOpen && (
            <div className="conflict-topbar-banner" role="alert">
              <span>
                <GitMerge size={15} /> Sync conflict between local edits and
                cloud revision {studio.conflict.remoteRevision}.
              </span>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => setDismissedConflict(null)}
              >
                Resolve merge
              </Button>
            </div>
          )}
          {studio.error && (
            <div className="global-error" role="alert">
              <span>{studio.error}</span>
              <Button
                variant="ghost"
                isIconOnly
                aria-label="Dismiss error"
                onPress={studio.clearError}
              >
                <X size={16} />
              </Button>
            </div>
          )}
          <main id="main-content" className="sf-main" tabIndex={-1}>
            <AnimatePresence mode="wait">
              <motion.div
                className="view-content"
                key={selectedId || view}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                {selected ? (
                  <EpisodeEditor
                    key={selected.id}
                    episode={selected}
                    onClose={() => navigate("ideas")}
                    onDirtyChange={changeDirty}
                    notify={notify}
                    onProduction={() => navigate("production")}
                  />
                ) : (
                  <>
                    {view === "overview" && (
                      <Overview
                        onNew={() => setNewEpisode(true)}
                        onView={navigate}
                        onEpisode={openEpisode}
                      />
                    )}
                    {view === "ideas" && (
                      <Ideas
                        onNew={() => setNewEpisode(true)}
                        onOpen={openEpisode}
                        notify={notify}
                      />
                    )}
                    {view === "edit-hub" && (
                      <EditHub
                        notify={notify}
                        onOpenEpisode={openEpisode}
                        onOpenSettings={() => navigate("settings")}
                      />
                    )}
                    {view === "resources" && <Resources notify={notify} />}
                    {view === "characters" && <Characters notify={notify} />}
                    {view === "templates" && (
                      <Templates notify={notify} onOpen={openEpisode} />
                    )}
                    {view === "production" && (
                      <Production notify={notify} onOpen={openEpisode} />
                    )}
                    {view === "settings" && (
                      <Settings
                        notify={notify}
                        onDirtyChange={changeDirty}
                      />
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
            <footer className="studio-footer">
              <span>
                Videlity <i /> Built for the spark, and everything after.
              </span>
              <span>Oops Protocol studio · English only</span>
            </footer>
          </main>
        </div>
        {newEpisode && (
          <NewEpisodeDialog
            onClose={() => setNewEpisode(false)}
            onCreated={(episode) => {
              setNewEpisode(false);
              openEpisode(episode);
              notify("New idea added. Make it a good one.");
            }}
            notify={notify}
          />
        )}
        {studio.conflict && conflictOpen && (
          <ConflictMergeDialog
            conflict={studio.conflict}
            onClose={() => setDismissedConflict(studio.conflict)}
            notify={notify}
          />
        )}
        {showNotifications && (
          <Dialog
            title="Your notifications"
            description="Updates from production runs and your ChatGPT companion."
            onClose={() => setShowNotifications(false)}
          >
            <div className="notification-list">
              {!studio.notifications.length ? (
                <EmptyState
                  title="All quiet in the studio"
                  description="When your companion reports a result, you’ll see it here."
                />
              ) : (
                studio.notifications.map((item) => (
                  <button
                    className={`notification-item ${item.read ? "" : "unread"}`}
                    key={item.id}
                    onClick={() => {
                      void studio
                        .markNotificationsRead([item.id])
                        .catch((error) => notify(errorText(error), "error"));
                      const episode = studio.workspace.episodes.find(
                        (episode) => episode.id === item.episodeId,
                      );
                      setShowNotifications(false);
                      if (episode) openEpisode(episode);
                    }}
                  >
                    <div className="notification-icon">
                      <Radio size={18} />
                    </div>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.message}</p>
                      <small>
                        {new Date(item.createdAt).toLocaleString("en-US")}
                      </small>
                    </div>
                    {!item.read && <i className="live-dot" />}
                  </button>
                ))
              )}
            </div>
            {unread > 0 && (
              <div className="dialog-actions">
                <Button
                  variant="secondary"
                  onPress={() => {
                    void studio
                      .markNotificationsRead(
                        studio.notifications
                          .filter((item) => !item.read)
                          .map((item) => item.id),
                      )
                      .catch((error) => notify(errorText(error), "error"));
                  }}
                >
                  Mark all as read
                </Button>
              </div>
            )}
          </Dialog>
        )}
        <AnimatePresence>
          {toast && (
            <motion.div
              className={`sf-toast ${toast.kind}`}
              role={toast.kind === "error" ? "alert" : "status"}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
            >
              <span className="toast-icon">
                {toast.kind === "success" ? (
                  <Check size={17} />
                ) : (
                  <X size={17} />
                )}
              </span>
              <span>{toast.message}</span>
              <Button
                variant="ghost"
                isIconOnly
                aria-label="Dismiss notification"
                onPress={() => setToast(null)}
              >
                <X size={15} />
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

function Brand({
  onNavigate,
}: {
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link
      className="sf-brand"
      href="/"
      aria-label="Videlity home"
      onClick={onNavigate}
    >
      <span className="videlity-mark" aria-hidden="true">
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
          <path
            d="m3 5 7 15L21 5"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="m11 5 5 3-5 3V5Z" fill="currentColor" />
        </svg>
        <i />
      </span>
      <span>
        vid<span className="brand-light">elity</span>
        <sup>✳</sup>
      </span>
    </Link>
  );
}

function Welcome({
  configured,
  error,
  signIn,
}: {
  configured: boolean;
  error: string | null;
  signIn: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [localError, setError] = useState(() => {
    if (typeof window === "undefined") return "";
    const reason = new URLSearchParams(window.location.search).get(
      "auth_error",
    );
    return reason === "owner_only"
      ? "This studio is private. Sign in with one of the approved Google accounts."
      : reason === "sign_in_failed"
        ? "Google sign-in could not be completed. Please try again."
        : "";
  });
  return (
    <div className="welcome-page">
      <div className="welcome-nav">
        <Brand />
        <span className="eyebrow">PRIVATE YOUTUBE WORKSPACE</span>
      </div>
      <main className="welcome-main">
        <div className="welcome-copy">
          <span className="pill">
            <i /> APPROVED ACCOUNT REQUIRED
          </span>
          <h1>
            Store the work.
            <br />
            <em>Make the video.</em>
          </h1>
          <p>
            Sign in with an approved Google account. Save your channel rules,
            characters, references, facts, scripts, storyboards, prompts, and
            production results in one private Supabase workspace.
          </p>
          <div className="welcome-actions">
            <Button
              size="lg"
              className="accent-button"
              isDisabled={!configured || busy}
              onPress={() => {
                setBusy(true);
                void signIn()
                  .catch((error) => setError(errorText(error)))
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? "Opening sign-in…" : "Sign in with Google"}
              <ArrowRight size={17} />
            </Button>
          </div>
          {!configured && (
            <div className="setup-callout">
              <Settings2 size={18} />
              <div>
                <strong>Supabase setup is required.</strong>
                <p>
                  Add the Supabase placeholders from <code>.virtual.env</code>{" "}
                  to your environment to enable your private workspace.
                </p>
              </div>
            </div>
          )}
          {(error || localError) && (
            <ErrorMessage error={localError || error || ""} />
          )}
          <div className="welcome-footnote">
            <Check size={14} /> Approved Google account · Private Supabase
            workspace · Your ChatGPT Plus session
          </div>
        </div>
        <div className="welcome-art" aria-hidden="true">
          <div className="orbital orbital-one" />
          <div className="orbital orbital-two" />
          <div className="art-spark">✳</div>
          <div className="art-card">
            <span>YOUTUBE VIDEO WORKSPACE</span>
            <h2>
              Channel rules
              <br />
              <em>and video plans.</em>
            </h2>
            <div className="art-wave">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="art-card-foot">
              <span>SUPABASE</span>
              <span>SHORTS + LONG-FORM ↗</span>
            </div>
          </div>
          <div className="floating-label label-one">
            <Lightbulb size={16} /> Channel rules
          </div>
          <div className="floating-label label-two">
            <Clapperboard size={16} /> Production brief
          </div>
        </div>
      </main>
      <footer className="welcome-footer">
        Google account → private Supabase workspace → YouTube production brief
      </footer>
    </div>
  );
}

function Overview({
  onNew,
  onView,
  onEpisode,
}: {
  onNew: () => void;
  onView: (view: View) => void;
  onEpisode: (episode: Episode) => void;
}) {
  const { workspace, runs } = useStudio();
  const active = runs.filter((run) =>
    ["queued", "in_progress"].includes(run.status),
  );
  const recent = [...workspace.episodes]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 4);
  const published = workspace.episodes.filter(
    (episode) => episode.status === "published",
  ).length;
  const publishedShorts = workspace.episodes.filter(
    (episode) => episode.status === "published" && episode.format === "short",
  ).length;
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR YOUTUBE WORKSPACE</span>
          <h1>
            Plan the next <em>video.</em>
            <span className="heading-star">✳</span>
          </h1>
          <p>Keep the channel, story, assets, and production handoff together.</p>
        </div>
        <Button className="accent-button" onPress={onNew}>
          <Plus size={17} /> New idea
        </Button>
      </div>
      <section className="overview-hero">
        <div className="hero-text">
          <span className="pill">
            <i /> THE OOPS PROTOCOL
          </span>
          <h2>
            Shorts.
            <br />
            <span>Long-form videos.</span>
          </h2>
          <p>
            Start with an idea, add the required detail, and save the brief
            before you hand it to ChatGPT.
          </p>
          <button className="hero-link" onClick={() => onView("ideas")}>
            Open ideas{" "}
            <span>
              <ArrowRight size={18} />
            </span>
          </button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="hero-art-word">
            what
            <br />
            <em>if?</em>
          </span>
          <div className="hero-orbit" />
          <div className="hero-sticker">
            <span>GOOD QUESTION.</span>
            <strong>BAD IDEA?</strong>
            <i>Let’s find out.</i>
          </div>
          <span className="hero-star">✳</span>
          <span className="hero-coordinate">SHORT STORIES. BIGGER WORLDS.</span>
        </div>
      </section>
      <div className="stats-grid">
        <Stat
          label="Ideas in the making"
          value={
            workspace.episodes.filter((episode) =>
              ["idea", "scripting"].includes(episode.status),
            ).length
          }
          icon={<Lightbulb size={18} />}
          hint="The beginning of something"
          color="orange"
        />
        <Stat
          label="In production"
          value={active.length}
          icon={<Clapperboard size={18} />}
          hint="Moving from words to frames"
          color="mint"
        />
        <Stat
          label="Resources collected"
          value={workspace.resources.length}
          icon={<FolderOpen size={18} />}
          hint="Your creative building blocks"
          color="purple"
        />
        <Stat
          label="Videos published"
          value={published}
          icon={<ArrowDownToLine size={18} />}
          hint={`${publishedShorts} Shorts · ${published - publishedShorts} long-form`}
          color="pink"
        />
      </div>
      <div className="overview-columns">
        <section>
          <SectionHeading
            eyebrow="KEEP THE MOMENTUM"
            title="On your workbench"
            action={
              <button className="text-link" onClick={() => onView("ideas")}>
                All episodes <ArrowRight size={14} />
              </button>
            }
          />
          {recent.length ? (
            <div className="workbench-list">
              {recent.map((episode, index) => (
                <button
                  className="workbench-row"
                  key={episode.id}
                  onClick={() => onEpisode(episode)}
                >
                  <div className={`episode-art art-${index % 4}`}>
                    <FlaskConical size={25} strokeWidth={1.4} />
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  </div>
                  <div className="workbench-detail">
                    <strong>{episode.title}</strong>
                    <span>
                      {episode.topic || "Untitled topic"} <i />{" "}
                      {videoFormatSettings[episode.format].label} ·{" "}
                      {formatDuration(episode.durationSeconds)} · {episode.aspectRatio}
                    </span>
                  </div>
                  <Status value={episode.status} />
                  <ArrowRight className="row-arrow" size={18} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Your workbench is wide open"
              description="Start with a question, a strange fact, or a wonderfully bad idea."
              action={
                <Button variant="secondary" onPress={onNew}>
                  <Plus size={16} /> Add your first idea
                </Button>
              }
            />
          )}
        </section>
        <section className="creative-toolkit">
          <SectionHeading
            eyebrow="MAKE IT YOURS"
            title="Your creative toolkit"
          />
          <button className="toolkit-card" onClick={() => onView("characters")}>
            <span className="toolkit-icon mint">
              <Users size={23} />
            </span>
            <div>
              <strong>A cast with character.</strong>
              <p>Add the characters, voices, and references you actually use.</p>
            </div>
            <ArrowRight size={18} />
          </button>
          <button className="toolkit-card" onClick={() => onView("resources")}>
            <span className="toolkit-icon purple">
              <FolderOpen size={23} />
            </span>
            <div>
              <strong>Less searching. More making.</strong>
              <p>References, voices, outros, and all the little pieces.</p>
            </div>
            <ArrowRight size={18} />
          </button>
          <button className="companion-card" onClick={() => onView("settings")}>
            <div>
              <Command size={21} />
              <span>YOUR CREATIVE COMPANION</span>
            </div>
            <strong>
              Your ChatGPT.
              <br />
              Your workflow.
            </strong>
            <p>
              Take a complete brief into your own ChatGPT session. Bring the
              results home.
            </p>
            <span className="text-link">
              Set up your companion <ArrowRight size={14} />
            </span>
          </button>
        </section>
      </div>
      <section className="process-strip">
        <div>
          <span className="eyebrow">A SMALL IDEA. A CLEAR PATH.</span>
          <h3>From “what if” to “watch this.”</h3>
        </div>
        <div className="process-steps">
          {[
            "Brainstorm",
            "Build the story",
            "Create in ChatGPT",
            "Review & share",
          ].map((step, index) => (
            <div key={step}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{step}</strong>
              {index !== 3 && <ChevronRight size={15} />}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function Stat({
  label,
  value,
  icon,
  hint,
  color,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  hint: string;
  color: string;
}) {
  return (
    <div className="stat-card">
      <div>
        <span className={`stat-icon ${color}`}>{icon}</span>
        <span>{label}</span>
      </div>
      <strong>{String(value).padStart(2, "0")}</strong>
      <small>{hint}</small>
    </div>
  );
}

function NewEpisodeDialog({
  onClose,
  onCreated,
  notify,
}: {
  onClose: () => void;
  onCreated: (episode: Episode) => void;
  notify: Notify;
}) {
  const { workspace, updateWorkspace, isSaving } = useStudio();
  const [title, setTitle] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [format, setFormat] = useState<VideoFormat>("short");
  const [error, setError] = useState("");
  const create = async () => {
    if (!title.trim()) {
      setError("Give your idea a working title.");
      return;
    }
    const template = workspace.templates.find((item) => item.id === templateId);
    const episode = createEpisode(title.trim(), template?.episode, format);
    try {
      await updateWorkspace({
        ...workspace,
        episodes: [episode, ...workspace.episodes],
      });
      onCreated(episode);
    } catch (error) {
      setError(errorText(error));
      notify(
        "Your idea could not be saved. Your title is still here.",
        "error",
      );
    }
  };
  const requestClose = () => {
    if (isSaving) return;
    if (
      (title.trim() || templateId || format !== "short") &&
      !window.confirm("Discard this unsaved idea?")
    )
      return;
    onClose();
  };
  return (
    <Dialog
      title="Every video starts somewhere."
      description="A working title is all you need. The details can follow."
      onClose={requestClose}
      busy={isSaving}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
        className="dialog-form"
      >
        <Field
          label="Working title"
          value={title}
          onChange={setTitle}
          placeholder="What if…"
          autoFocus
          required
          maxLength={200}
          disabled={isSaving}
        />
        <SelectField
          label="Video format"
          disabled={isSaving}
          value={format}
          onChange={(value) => {
            setFormat(value as VideoFormat);
            setTemplateId("");
          }}
        >
          {videoFormats.map((value) => (
            <option key={value} value={value}>
              {videoFormatSettings[value].label} · {videoFormatSettings[value].aspectRatio}
            </option>
          ))}
        </SelectField>
        <p className="field-hint creation-format-hint">
          {templateId
            ? "The selected template supplies the runtime and creative structure."
            : `${videoFormatSettings[format].label} · ${videoFormatSettings[format].aspectRatio}, starting at ${formatDuration(videoFormatSettings[format].defaultDuration)}.`}{" "}
          You can edit the runtime and structure in the studio.
        </p>
        <SelectField
          label="Start from a template"
          disabled={isSaving}
          value={templateId}
          onChange={setTemplateId}
        >
          <option value="">Blank episode</option>
          {workspace.templates
            .filter((template) => template.episode.format === format)
            .map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
        </SelectField>
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" isDisabled={isSaving} onPress={requestClose}>
            Cancel
          </Button>
          <Button type="submit" className="accent-button" isDisabled={isSaving}>
            {isSaving ? "Creating…" : "Create idea"}
            <ArrowRight size={16} />
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
