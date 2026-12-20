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
  Compass,
  ExternalLink,
  FolderOpen,
  GitMerge,
  Layers,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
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
  type RefObject,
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
import { ConflictMergeDialog } from "./conflict-dialog";
import { EditHub } from "./edit-hub";
import { EpisodeEditor, Ideas } from "./episodes";
import { Characters, Resources, Templates } from "./library";
import {
  OnboardingTour,
  TOUR_STEPS,
  hasCompletedOnboarding,
  markOnboardingCompleted,
} from "./onboarding-tour";
import { Production, Settings } from "./production-settings";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  HelpTip,
  Loading,
  SectionHeading,
  SelectField,
  Status,
  errorText,
  formatDuration,
  type Notify,
} from "./ui";

type View =
  | "overview"
  | "ideas"
  | "edit-hub"
  | "resources"
  | "characters"
  | "production"
  | "templates"
  | "settings";

const VALID_VIEWS = new Set<View>([
  "overview",
  "ideas",
  "edit-hub",
  "resources",
  "characters",
  "production",
  "templates",
  "settings",
]);

const SYNC_LABELS: Record<SyncStatus, string> = {
  synced: "Synced",
  local_ahead: "Local ahead",
  remote_ahead: "Remote ahead",
  conflict: "Conflict",
  offline: "Offline",
};

const NAVIGATION: {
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
  {
    id: "templates",
    label: "Templates",
    icon: BookOpen,
    group: "CREATE",
  },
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
  if (viewParam && VALID_VIEWS.has(viewParam as View)) {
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
  const episodesRef = useRef(studio.workspace.episodes);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const sidebarRef = useRef<HTMLElement>(null);
  const [newEpisode, setNewEpisode] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [tourStep, setTourStep] = useState<number | null>(null);
  const [tourAutoCheckedFor, setTourAutoCheckedFor] = useState<string | null>(
    null,
  );
  const [toast, setToast] = useState<{
    message: string;
    kind: "success" | "error";
  } | null>(null);

  const changeDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirty(value);
  };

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
    setTourAutoCheckedFor(null);
    setTourStep(null);
  }

  // Auto-launch the forced-click onboarding tour once for brand-new users with zero episodes.
  if (
    activeUserId !== null &&
    routeHydrated &&
    tourAutoCheckedFor !== activeUserId
  ) {
    setTourAutoCheckedFor(activeUserId);
    if (
      studio.workspace.episodes.length === 0 &&
      !selectedId &&
      view === "overview" &&
      !hasCompletedOnboarding(activeUserId)
    ) {
      setTourStep(0);
    }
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
      ).filter(
        (item) =>
          item.getClientRects().length > 0 &&
          window.getComputedStyle(item).visibility !== "hidden",
      );

    const focusDrawer = () => {
      if (!active || !sidebarRef.current) return;
      if (sidebarRef.current.contains(document.activeElement)) return;
      focusable()[0]?.focus();
    };

    focusDrawer();
    const frameId = window.requestAnimationFrame(focusDrawer);
    const timerId = window.setTimeout(focusDrawer, 40);
    const lateTimerId = window.setTimeout(focusDrawer, 120);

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
      window.clearTimeout(lateTimerId);
      if (surface) surface.inert = false;
      document.removeEventListener("keydown", keydown);
      breakpoint.removeEventListener("change", resize);
      const restoreTarget =
        previous && previous !== document.body
          ? previous
          : surface?.querySelector<HTMLElement>(
              '[aria-label="Open navigation"]',
            );
      restoreTarget?.focus();
    };
  }, [mobileMenu]);

  const notify: Notify = (message, kind = "success") => {
    setToast({ message, kind });
  };

  const finishTour = (completed: boolean) => {
    setTourStep(null);
    markOnboardingCompleted(activeUserId);
    if (completed) {
      notify("Tutorial complete. You’re ready to build your first video.");
    }
  };

  const startTour = () => {
    if (
      !canLeaveView(
        "Wait for the current save to finish before starting the tutorial.",
        "Leave unsaved changes to start the tutorial?",
      )
    ) {
      return;
    }
    setNewEpisode(false);
    setSelectedId(null);
    setView("overview");
    setMobileMenu(false);
    setTourStep(0);
  };

  const openNewEpisodeDialog = () => {
    setNewEpisode(true);
    if (tourStep === 0) setTourStep(1);
  };

  const canLeaveView = (savingMessage: string, confirmMessage: string) => {
    if (studio.isSaving) {
      notify(savingMessage, "error");
      return false;
    }
    if (dirtyRef.current && !window.confirm(confirmMessage)) {
      return false;
    }
    changeDirty(false);
    return true;
  };

  const navigate = (next: View) => {
    if (
      !canLeaveView(
        "Wait for the current save to finish before leaving this view.",
        "You have unsaved changes. Leave without saving?",
      )
    ) {
      return;
    }
    setSelectedId(null);
    setView(next);
    setMobileMenu(false);
  };

  const openEpisode = (episode: Episode) => {
    if (
      !canLeaveView(
        "Wait for the current save to finish before opening another video.",
        "Leave your unsaved changes?",
      )
    ) {
      return;
    }
    setSelectedId(episode.id);
    setView("ideas");
  };

  const handleSignOut = () => {
    if (
      dirty &&
      !window.confirm("Leave your unsaved changes and sign out?")
    ) {
      return;
    }
    void studio
      .signOut()
      .then(() => {
        changeDirty(false);
        setView("overview");
        setSelectedId(null);
        setHydratedForUser(null);
        setDismissedConflict(null);
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", window.location.pathname);
        }
      })
      .catch((error) => notify(errorText(error), "error"));
  };

  const unread = studio.notifications.filter((item) => !item.read).length;
  const selected = studio.workspace.episodes.find(
    (episode) => episode.id === selectedId,
  );
  const busy = studio.isSaving;
  const hasActiveRuns = studio.runs.some((run) =>
    ["queued", "in_progress"].includes(run.status),
  );

  if (studio.isLoading) {
    return (
      <div className="studio-loading">
        <Brand />
        <Loading />
      </div>
    );
  }

  if (studio.mode === "cloud" && !studio.user) {
    return (
      <Welcome
        configured={studio.configured}
        error={studio.error}
        signIn={studio.signIn}
      />
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`sf-studio ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      >
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>

        {mobileMenu && (
          <button
            type="button"
            className="mobile-overlay"
            aria-label="Close navigation"
            onClick={() => setMobileMenu(false)}
          />
        )}

        <StudioSidebar
          sidebarRef={sidebarRef}
          mobileMenu={mobileMenu}
          collapsed={sidebarCollapsed}
          view={view}
          channelName={studio.workspace.channel.name}
          userEmail={studio.user?.email}
          hasActiveRuns={hasActiveRuns}
          busy={busy}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
          onCloseMobile={() => setMobileMenu(false)}
          onNavigate={navigate}
          onSignOut={handleSignOut}
        />

        <div className="sf-workspace">
          <StudioTopbar
            mobileMenu={mobileMenu}
            view={view}
            selectedEpisode={selected}
            syncStatus={studio.syncStatus}
            hasConflict={Boolean(studio.conflict)}
            daemonConnected={studio.daemon.connected}
            busy={busy}
            syncingNow={syncingNow}
            unread={unread}
            onOpenMobileMenu={() => setMobileMenu(true)}
            onOpenConflict={() => setDismissedConflict(null)}
            onSyncNow={() => {
              if (dirty) {
                notify("Save your unsaved changes before syncing.", "error");
                return;
              }
              setSyncingNow(true);
              void studio
                .syncNow()
                .then(() => notify("Workspace synced."))
                .catch((error) => notify(errorText(error), "error"))
                .finally(() => setSyncingNow(false));
            }}
            onRefresh={() => {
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
            onOpenNotifications={() => setShowNotifications(true)}
            onStartTour={startTour}
          />

          {studio.conflict && !conflictOpen && (
            <div className="conflict-topbar-banner" role="alert">
              <span className="tabular-nums">
                <GitMerge size={15} aria-hidden="true" /> Sync conflict between
                local edits and cloud revision {studio.conflict.remoteRevision}.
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
                <X size={16} aria-hidden="true" />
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
                        onNew={openNewEpisodeDialog}
                        onView={navigate}
                        onEpisode={openEpisode}
                      />
                    )}
                    {view === "ideas" && (
                      <Ideas
                        onNew={openNewEpisodeDialog}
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
              <span>Videlity</span>
              <span>English workspace</span>
            </footer>
          </main>
        </div>

        {newEpisode && (
          <NewEpisodeDialog
            onClose={() => setNewEpisode(false)}
            onCreated={(episode) => {
              setNewEpisode(false);
              openEpisode(episode);
              if (tourStep !== null && tourStep <= 2) {
                setTourStep(3);
              }
              notify("Episode created.");
            }}
            notify={notify}
          />
        )}

        {tourStep !== null && (
          <OnboardingTour
            stepIndex={tourStep}
            onAdvance={(next) => {
              if (next >= TOUR_STEPS.length) {
                finishTour(true);
              } else {
                setTourStep(next);
              }
            }}
            onSkip={() => finishTour(false)}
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
          <NotificationsDialog
            notifications={studio.notifications}
            episodes={studio.workspace.episodes}
            unread={unread}
            onClose={() => setShowNotifications(false)}
            onOpenEpisode={openEpisode}
            onMarkRead={(ids) => {
              void studio
                .markNotificationsRead(ids)
                .catch((error) => notify(errorText(error), "error"));
            }}
          />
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
              <span className="toast-icon" aria-hidden="true">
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
                <X size={15} aria-hidden="true" />
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

function StudioSidebar({
  sidebarRef,
  mobileMenu,
  collapsed,
  view,
  channelName,
  userEmail,
  hasActiveRuns,
  busy,
  onToggleCollapse,
  onCloseMobile,
  onNavigate,
  onSignOut,
}: {
  sidebarRef: RefObject<HTMLElement | null>;
  mobileMenu: boolean;
  collapsed: boolean;
  view: View;
  channelName: string;
  userEmail?: string;
  hasActiveRuns: boolean;
  busy: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onNavigate: (next: View) => void;
  onSignOut: () => void;
}) {
  const [railTip, setRailTip] = useState<{
    label: string;
    top: number;
    left: number;
  } | null>(null);
  const railMode = collapsed && !mobileMenu;

  const showRailTip = (label: string, element: HTMLElement | null) => {
    if (!railMode || !element) return;
    const rect = element.getBoundingClientRect();
    setRailTip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };

  const hideRailTip = () => setRailTip(null);

  return (
    <aside
      ref={sidebarRef}
      id="studio-navigation"
      className={`sf-sidebar ${railMode ? "is-collapsed" : ""} ${mobileMenu ? "is-open" : ""}`}
      aria-label="Main navigation"
    >
      <div className="sidebar-brand">
        <Brand
          compact={railMode}
          onNavigate={(event) => {
            event.preventDefault();
            onNavigate("overview");
          }}
        />
        <Button
          className="desktop-only sidebar-collapse-btn"
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label={railMode ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!railMode}
          onPress={() => {
            hideRailTip();
            onToggleCollapse();
          }}
        >
          {railMode ? (
            <PanelLeftOpen size={17} aria-hidden="true" />
          ) : (
            <PanelLeftClose size={17} aria-hidden="true" />
          )}
        </Button>
        <Button
          className="mobile-only"
          isIconOnly
          variant="ghost"
          aria-label="Close navigation"
          onPress={onCloseMobile}
        >
          <X size={19} aria-hidden="true" />
        </Button>
      </div>

      <div
        className="channel-switch"
        onMouseEnter={(event) => showRailTip(channelName, event.currentTarget)}
        onMouseLeave={hideRailTip}
      >
        <div className="channel-avatar" aria-hidden="true">
          {(channelName.trim().slice(0, 2) || "vs").toLowerCase()}
          <span />
        </div>
        <div className="sidebar-label-wrap">
          <strong>{channelName}</strong>
        </div>
      </div>

      <nav>
        {NAVIGATION.map((item, index) => (
          <div key={item.id}>
            {index > 0 && item.group !== NAVIGATION[index - 1].group && (
              <hr className="nav-divider" aria-hidden="true" />
            )}
            <button
              type="button"
              className={`nav-item ${view === item.id ? "active" : ""}`}
              aria-label={item.label}
              onClick={() => onNavigate(item.id)}
              onMouseEnter={(event) =>
                showRailTip(item.label, event.currentTarget)
              }
              onFocus={(event) => showRailTip(item.label, event.currentTarget)}
              onMouseLeave={hideRailTip}
              onBlur={hideRailTip}
              aria-current={view === item.id ? "page" : undefined}
            >
              <item.icon size={18} strokeWidth={1.65} aria-hidden="true" />
              <span className="nav-item-label">{item.label}</span>
              {item.id === "production" && hasActiveRuns && (
                <i className="live-dot" aria-hidden="true" />
              )}
            </button>
          </div>
        ))}
      </nav>

      <hr className="nav-divider" aria-hidden="true" />

      <div className="sidebar-external" aria-label="External AI studios">
        <a
          className="nav-item"
          href="https://flow.google"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Google Flow"
          onMouseEnter={(event) =>
            showRailTip("Google Flow", event.currentTarget)
          }
          onFocus={(event) => showRailTip("Google Flow", event.currentTarget)}
          onMouseLeave={hideRailTip}
          onBlur={hideRailTip}
        >
          <Sparkles size={17} strokeWidth={1.65} aria-hidden="true" />
          <span className="nav-item-label">Google Flow</span>
          <ExternalLink
            size={12}
            className="nav-ext-icon"
            aria-hidden="true"
          />
        </a>
        <a
          className="nav-item"
          href="https://flowmusic.google"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Google Flow Music"
          onMouseEnter={(event) =>
            showRailTip("Flow Music", event.currentTarget)
          }
          onFocus={(event) => showRailTip("Flow Music", event.currentTarget)}
          onMouseLeave={hideRailTip}
          onBlur={hideRailTip}
        >
          <Music size={17} strokeWidth={1.65} aria-hidden="true" />
          <span className="nav-item-label">Flow Music</span>
          <ExternalLink
            size={12}
            className="nav-ext-icon"
            aria-hidden="true"
          />
        </a>
      </div>

      <div className="sidebar-bottom">
        <div className="account">
          <div
            className="account-avatar"
            aria-hidden="true"
            onMouseEnter={(event) =>
              userEmail && showRailTip(userEmail, event.currentTarget)
            }
            onMouseLeave={hideRailTip}
          >
            {userEmail?.slice(0, 1).toUpperCase() || "Y"}
          </div>
          <div className="sidebar-label-wrap">
            <span>{userEmail}</span>
          </div>
          {userEmail && (
            <Button
              isIconOnly
              variant="ghost"
              aria-label="Sign out"
              isDisabled={busy}
              onPress={onSignOut}
              onMouseEnter={(event) =>
                showRailTip("Sign out", event.currentTarget as HTMLElement)
              }
              onFocus={(event) =>
                showRailTip("Sign out", event.currentTarget as HTMLElement)
              }
              onMouseLeave={hideRailTip}
              onBlur={hideRailTip}
            >
              <LogOut size={16} aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>

      {railMode && railTip && (
        <div
          className="sf-rail-tooltip"
          role="tooltip"
          style={{ top: railTip.top, left: railTip.left }}
        >
          {railTip.label}
        </div>
      )}
    </aside>
  );
}

function StudioTopbar({
  mobileMenu,
  view,
  selectedEpisode,
  syncStatus,
  hasConflict,
  daemonConnected,
  busy,
  syncingNow,
  unread,
  onOpenMobileMenu,
  onOpenConflict,
  onSyncNow,
  onRefresh,
  onOpenNotifications,
  onStartTour,
}: {
  mobileMenu: boolean;
  view: View;
  selectedEpisode?: Episode;
  syncStatus: SyncStatus;
  hasConflict: boolean;
  daemonConnected: boolean;
  busy: boolean;
  syncingNow: boolean;
  unread: number;
  onOpenMobileMenu: () => void;
  onOpenConflict: () => void;
  onSyncNow: () => void;
  onRefresh: () => void;
  onOpenNotifications: () => void;
  onStartTour: () => void;
}) {
  return (
    <header className="sf-topbar">
      <div className="breadcrumb">
        <Button
          className="mobile-only"
          isIconOnly
          variant="ghost"
          aria-label="Open navigation"
          aria-expanded={mobileMenu}
          aria-controls="studio-navigation"
          onPress={onOpenMobileMenu}
        >
          <Menu size={20} aria-hidden="true" />
        </Button>
        <span>Workspace</span>
        <ChevronRight size={13} aria-hidden="true" />
        <strong>
          {selectedEpisode
            ? "Episode studio"
            : NAVIGATION.find((item) => item.id === view)?.label}
        </strong>
      </div>

      <div className="topbar-actions">
        {hasConflict || syncStatus === "conflict" ? (
          <button
            type="button"
            className="sync-pill sync-conflict"
            onClick={onOpenConflict}
          >
            <i aria-hidden="true" />
            {SYNC_LABELS[syncStatus]}
          </button>
        ) : (
          <span className={`sync-pill sync-${syncStatus}`}>
            <i aria-hidden="true" />
            {SYNC_LABELS[syncStatus]}
          </span>
        )}
        {daemonConnected && (
          <span className="sync-pill daemon-pill">
            <Server size={12} aria-hidden="true" />
            Daemon ready
          </span>
        )}
        <span className={`save-indicator ${busy ? "saving" : ""}`}>
          <i aria-hidden="true" />
          {busy ? "Saving…" : "Saved"}
        </span>
        <Button
          variant="secondary"
          size="sm"
          isDisabled={busy || syncingNow}
          onPress={onSyncNow}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {syncingNow ? "Syncing…" : "Sync now"}
        </Button>
        <Button
          variant="ghost"
          isIconOnly
          aria-label="Start interactive tutorial"
          onPress={onStartTour}
        >
          <Compass size={17} aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          isIconOnly
          aria-label="Refresh workspace"
          isDisabled={busy}
          onPress={onRefresh}
        >
          <RefreshCw size={17} aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          isIconOnly
          aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
          onPress={onOpenNotifications}
        >
          <Bell size={18} aria-hidden="true" />
          {unread > 0 && <span className="notification-dot" />}
        </Button>
      </div>
    </header>
  );
}

function Brand({
  compact = false,
  onNavigate,
}: {
  compact?: boolean;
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
      {!compact && (
        <span className="brand-text">
          vid<span className="brand-light">elity</span>
        </span>
      )}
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
      <header className="welcome-nav">
        <Brand />
        <span className="muted">Private YouTube workspace</span>
      </header>

      <main className="welcome-main">
        <section className="welcome-card" aria-labelledby="welcome-heading">
          <h1 id="welcome-heading">
            Store the work.
            <br />
            <em>Make the video.</em>
          </h1>
          <p>
            Sign in with an approved Google account to manage scripts, assets,
            storyboards, and production runs in one private Supabase workspace.
          </p>

          <div className="welcome-actions">
            <Button
              size="lg"
              className="accent-button"
              fullWidth
              isDisabled={!configured || busy}
              onPress={() => {
                setBusy(true);
                void signIn()
                  .catch((cause) => setError(errorText(cause)))
                  .finally(() => setBusy(false));
              }}
            >
              {busy ? "Opening sign-in…" : "Sign in with Google"}
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </div>

          {!configured && (
            <div className="setup-callout">
              <Settings2 size={18} aria-hidden="true" />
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

          <p className="welcome-footnote">
            <Check size={14} aria-hidden="true" /> Approved Google account ·
            Private Supabase workspace · Google Flow &amp; Lyria
          </p>
        </section>
      </main>

      <footer className="welcome-footer">
        Videlity · English workspace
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
  const draftingCount = workspace.episodes.filter((episode) =>
    ["idea", "scripting"].includes(episode.status),
  ).length;

  return (
    <>
      <div className="page-heading">
        <div className="heading-with-tip">
          <h1>
            Plan the next <em>video.</em>
          </h1>
          <HelpTip
            label="About Overview"
            text="Keep your channel rules, episode drafts, media bins, Google Flow / Flow Music handoffs, and production runs together."
          />
        </div>
        <Button
          className="accent-button"
          data-tour="new-idea-button"
          onPress={onNew}
        >
          <Plus size={17} aria-hidden="true" /> New idea
        </Button>
      </div>

      <div className="stats-grid">
        <Stat
          label="Ideas & scripts"
          value={draftingCount}
          icon={<Lightbulb size={18} aria-hidden="true" />}
          hint="Active drafts"
          color="orange"
        />
        <Stat
          label="In production"
          value={active.length}
          icon={<Clapperboard size={18} aria-hidden="true" />}
          hint="Queued or running"
          color="mint"
        />
        <Stat
          label="Resources"
          value={workspace.resources.length}
          icon={<FolderOpen size={18} aria-hidden="true" />}
          hint="Media & references"
          color="purple"
        />
        <Stat
          label="Published"
          value={published}
          icon={<ArrowDownToLine size={18} aria-hidden="true" />}
          hint={`${publishedShorts} Shorts · ${published - publishedShorts} long-form`}
          color="pink"
        />
      </div>

      <div className="overview-columns">
        <section>
          <SectionHeading
            title="On your workbench"
            action={
              <button
                type="button"
                className="text-link"
                onClick={() => onView("ideas")}
              >
                All episodes <ArrowRight size={14} aria-hidden="true" />
              </button>
            }
          />
          {recent.length ? (
            <div className="workbench-list">
              {recent.map((episode, index) => (
                <button
                  type="button"
                  className="workbench-row"
                  key={episode.id}
                  onClick={() => onEpisode(episode)}
                >
                  <span className="workbench-index tabular-nums" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="workbench-detail">
                    <strong>{episode.title}</strong>
                    <span className="tabular-nums">
                      {episode.topic || "Untitled topic"} <i aria-hidden="true" />{" "}
                      {videoFormatSettings[episode.format].label} ·{" "}
                      {formatDuration(episode.durationSeconds)} ·{" "}
                      {episode.aspectRatio}
                    </span>
                  </div>
                  <Status value={episode.status} />
                  <ArrowRight
                    className="row-arrow"
                    size={18}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              title="Your workbench is empty"
              description="Start with a working title, format, and rough outline."
              action={
                <Button variant="secondary" onPress={onNew}>
                  <Plus size={16} aria-hidden="true" /> Add your first idea
                </Button>
              }
            />
          )}
        </section>

        <section className="creative-toolkit">
          <SectionHeading title="Quick navigation" />
          <button
            type="button"
            className="toolkit-card"
            onClick={() => onView("edit-hub")}
          >
            <span className="toolkit-icon orange" aria-hidden="true">
              <Layers size={21} />
            </span>
            <div>
              <strong>Edit hub</strong>
            </div>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="toolkit-card"
            onClick={() => onView("characters")}
          >
            <span className="toolkit-icon mint" aria-hidden="true">
              <Users size={21} />
            </span>
            <div>
              <strong>Character bible</strong>
            </div>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="toolkit-card"
            onClick={() => onView("resources")}
          >
            <span className="toolkit-icon purple" aria-hidden="true">
              <FolderOpen size={21} />
            </span>
            <div>
              <strong>Resource library</strong>
            </div>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="toolkit-card"
            onClick={() => onView("settings")}
          >
            <span className="toolkit-icon pink" aria-hidden="true">
              <Settings2 size={21} />
            </span>
            <div>
              <strong>Companion &amp; settings</strong>
            </div>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </section>
      </div>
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
      <strong className="tabular-nums">{String(value).padStart(2, "0")}</strong>
      <small className="tabular-nums">{hint}</small>
    </div>
  );
}

function NotificationsDialog({
  notifications,
  episodes,
  unread,
  onClose,
  onOpenEpisode,
  onMarkRead,
}: {
  notifications: ReturnType<typeof useStudio>["notifications"];
  episodes: Episode[];
  unread: number;
  onClose: () => void;
  onOpenEpisode: (episode: Episode) => void;
  onMarkRead: (ids: string[]) => void;
}) {
  return (
    <Dialog
      title="Your notifications"
      description="Updates from your production runs."
      onClose={onClose}
    >
      <div className="notification-list">
        {!notifications.length ? (
          <EmptyState
            title="All quiet in the studio"
            description="When your companion reports a result, you’ll see it here."
          />
        ) : (
          notifications.map((item) => (
            <button
              type="button"
              className={`notification-item ${item.read ? "" : "unread"}`}
              key={item.id}
              onClick={() => {
                onMarkRead([item.id]);
                const episode = episodes.find(
                  (entry) => entry.id === item.episodeId,
                );
                onClose();
                if (episode) onOpenEpisode(episode);
              }}
            >
              <div className="notification-icon" aria-hidden="true">
                <Radio size={18} />
              </div>
              <div>
                <strong>{item.title}</strong>
                <p>{item.message}</p>
                <small className="tabular-nums">
                  {new Date(item.createdAt).toLocaleString("en-US")}
                </small>
              </div>
              {!item.read && <i className="live-dot" aria-hidden="true" />}
            </button>
          ))
        )}
      </div>
      {unread > 0 && (
        <div className="dialog-actions">
          <Button
            variant="secondary"
            onPress={() =>
              onMarkRead(
                notifications
                  .filter((item) => !item.read)
                  .map((item) => item.id),
              )
            }
          >
            Mark all as read
          </Button>
        </div>
      )}
    </Dialog>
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
    } catch (cause) {
      setError(errorText(cause));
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
    ) {
      return;
    }
    onClose();
  };

  return (
    <Dialog
      title="New idea"
      description="Enter a working title and format."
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
          data-tour="new-episode-title"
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
              {videoFormatSettings[value].label} ·{" "}
              {videoFormatSettings[value].aspectRatio}
            </option>
          ))}
        </SelectField>
        <p className="field-hint creation-format-hint tabular-nums">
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
          <Button
            variant="secondary"
            isDisabled={isSaving}
            onPress={requestClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="accent-button"
            data-tour="new-episode-submit"
            isDisabled={isSaving}
          >
            {isSaving ? "Creating…" : "Create idea"}
            <ArrowRight size={16} aria-hidden="true" />
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
