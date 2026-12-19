"use client";

import { ArrowDown, X } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";

export type TourStepId =
  | "new-idea"
  | "fill-title"
  | "submit-create"
  | "fill-hook"
  | "tab-storyboard"
  | "tab-flow"
  | "copy-flow-pack"
  | "tab-roughcut"
  | "add-clip"
  | "export-short";

type TourStep = {
  id: TourStepId;
  selector: string;
  action: string;
  requiresText?: boolean;
};

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "new-idea",
    selector: '[data-tour="new-idea-button"]',
    action: "Click New idea to start your Short.",
  },
  {
    id: "fill-title",
    selector: '[data-tour="new-episode-title"]',
    action: "Type your own Short title, then click Next step.",
    requiresText: true,
  },
  {
    id: "submit-create",
    selector: '[data-tour="new-episode-submit"]',
    action: "Click Create idea to build your workspace.",
  },
  {
    id: "fill-hook",
    selector: '[data-tour="episode-hook-input"]',
    action: "Write the opening hook for your Short, then click Next step.",
    requiresText: true,
  },
  {
    id: "tab-storyboard",
    selector: '[data-tour="episode-tab-storyboard"]',
    action: "Click Storyboard to review your timed beats.",
  },
  {
    id: "tab-flow",
    selector: '[data-tour="episode-tab-flow"]',
    action: "Click Flow & Music to open Google Flow / Veo and Lyria.",
  },
  {
    id: "copy-flow-pack",
    selector: '[data-tour="copy-flow-pack"]',
    action: "Click Copy Google Flow / Veo prompt pack to grab your shots.",
  },
  {
    id: "tab-roughcut",
    selector: '[data-tour="episode-tab-roughcut"]',
    action: "Click Rough cut & CapCut to assemble your Short.",
  },
  {
    id: "add-clip",
    selector: '[data-tour="roughcut-add-clip"]',
    action: "Click Add clip to place your first clip on the timeline.",
  },
  {
    id: "export-short",
    selector: '[data-tour="roughcut-export-manifest"]',
    action: "Click Manifest JSON to export your Short package.",
  },
];

export function onboardingStorageKey(userId?: string | null): string {
  return `videlity:onboarding:${userId || "signed-out"}`;
}

export function hasCompletedOnboarding(userId?: string | null): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(onboardingStorageKey(userId)) === "done";
  } catch {
    return false;
  }
}

export function markOnboardingCompleted(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(onboardingStorageKey(userId), "done");
  } catch {
    /* Ignore storage quota or private browsing errors. */
  }
}

type Rect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

const PAD = 6;

function clampCardPosition(
  rect: Rect,
  vw: number,
  vh: number,
  hasButton: boolean,
): CSSProperties {
  const cardWidth = Math.min(296, Math.max(228, vw - 24));
  const estimatedHeight = hasButton ? 148 : 114;
  const preferBelow = rect.top + rect.height + PAD + estimatedHeight + 16 < vh;
  const top = preferBelow
    ? Math.min(vh - estimatedHeight - 12, rect.top + rect.height + PAD + 12)
    : Math.max(12, rect.top - PAD - estimatedHeight - 12);
  const left = Math.max(
    12,
    Math.min(vw - cardWidth - 12, rect.left + rect.width / 2 - cardWidth / 2),
  );
  return { top, left, width: cardWidth };
}

export function OnboardingTour({
  stepIndex,
  onAdvance,
  onSkip,
}: {
  stepIndex: number;
  onAdvance: (nextIndex: number) => void;
  onSkip: () => void;
}) {
  const step = TOUR_STEPS[stepIndex];
  const [rect, setRect] = useState<Rect | null>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const [pulseKey, setPulseKey] = useState(0);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const [textReady, setTextReady] = useState(false);

  useEffect(() => {
    if (!step) return;
    let rafId = 0;
    let scrolledForStep = false;

    const measure = () => {
      const target = document.querySelector<HTMLElement>(step.selector);
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      if (!target) {
        setRect(null);
        setPortalRoot(document.body);
      } else {
        if (!scrolledForStep) {
          scrolledForStep = true;
          target.scrollIntoView?.({ block: "center", behavior: "auto" });
        }
        const dialog = target.closest<HTMLElement>("dialog[open]");
        setPortalRoot(dialog ?? document.body);
        const box = target.getBoundingClientRect();
        if (box.width > 0 && box.height > 0) {
          setRect({
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
          });
        }
      }
      rafId = window.requestAnimationFrame(measure);
    };

    rafId = window.requestAnimationFrame(measure);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [step]);

  useEffect(() => {
    if (!step) return;
    let attachedTarget: HTMLElement | null = null;
    let observer: MutationObserver | null = null;

    const advance = () => {
      onAdvance(stepIndex + 1);
    };

    const handleInput = (event: Event) => {
      const field = event.target as HTMLInputElement | HTMLTextAreaElement | null;
      setTextReady(Boolean(field && field.value.trim().length > 0));
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.shiftKey) return;
      const field = event.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (field?.tagName === "TEXTAREA") return;
      if (field && field.value.trim().length > 0) {
        event.preventDefault();
        advance();
      }
    };

    const handleClick = () => {
      if (step.id === "new-idea" || step.id === "submit-create") {
        // State transition in StudioApp advances once the dialog/editor opens.
        return;
      }
      advance();
    };

    const attach = () => {
      const next = document.querySelector<HTMLElement>(step.selector);
      if (next === attachedTarget) return;
      if (attachedTarget) {
        attachedTarget.removeEventListener("input", handleInput);
        attachedTarget.removeEventListener("keydown", handleKeyDown);
        attachedTarget.removeEventListener("click", handleClick);
      }
      attachedTarget = next;
      if (attachedTarget) {
        if (step.requiresText) {
          const field = attachedTarget as
            | HTMLInputElement
            | HTMLTextAreaElement;
          setTextReady(field.value.trim().length > 0);
          attachedTarget.addEventListener("input", handleInput);
          attachedTarget.addEventListener("keydown", handleKeyDown);
        } else {
          attachedTarget.addEventListener("click", handleClick);
        }
      }
    };

    attach();
    observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer?.disconnect();
      if (attachedTarget) {
        attachedTarget.removeEventListener("input", handleInput);
        attachedTarget.removeEventListener("keydown", handleKeyDown);
        attachedTarget.removeEventListener("click", handleClick);
      }
    };
  }, [onAdvance, step, stepIndex]);

  if (!step || !portalRoot || !rect) return null;

  const holeTop = Math.max(0, rect.top - PAD);
  const holeLeft = Math.max(0, rect.left - PAD);
  const holeRight = Math.min(viewport.w, rect.left + rect.width + PAD);
  const holeBottom = Math.min(viewport.h, rect.top + rect.height + PAD);
  const pulse = () => setPulseKey((value) => value + 1);
  const pct = Math.round(((stepIndex + 1) / TOUR_STEPS.length) * 100);

  const overlay = (
    <div
      className="sf-tour-root"
      role="region"
      aria-label="Interactive Short builder tutorial"
    >
      <div
        className="sf-tour-scrim"
        style={{ top: 0, left: 0, right: 0, height: holeTop }}
        onClick={pulse}
        aria-hidden="true"
      />
      <div
        className="sf-tour-scrim"
        style={{ top: holeBottom, left: 0, right: 0, bottom: 0 }}
        onClick={pulse}
        aria-hidden="true"
      />
      <div
        className="sf-tour-scrim"
        style={{
          top: holeTop,
          left: 0,
          width: holeLeft,
          height: Math.max(0, holeBottom - holeTop),
        }}
        onClick={pulse}
        aria-hidden="true"
      />
      <div
        className="sf-tour-scrim"
        style={{
          top: holeTop,
          left: holeRight,
          right: 0,
          height: Math.max(0, holeBottom - holeTop),
        }}
        onClick={pulse}
        aria-hidden="true"
      />

      <div
        key={pulseKey}
        className="sf-tour-ring"
        style={{
          top: holeTop,
          left: holeLeft,
          width: Math.max(0, holeRight - holeLeft),
          height: Math.max(0, holeBottom - holeTop),
        }}
        aria-hidden="true"
      />

      <div
        className="sf-tour-card"
        style={clampCardPosition(
          rect,
          viewport.w,
          viewport.h,
          Boolean(step.requiresText),
        )}
        aria-live="polite"
      >
        <div className="sf-tour-card-head">
          <span className="tabular-nums">
            Step {stepIndex + 1} / {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            className="sf-tour-skip"
            aria-label="Skip tutorial"
            onClick={onSkip}
          >
            <X size={14} aria-hidden="true" /> Skip
          </button>
        </div>
        <div className="sf-tour-progress" aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
        <p>
          <ArrowDown size={14} aria-hidden="true" /> {step.action}
        </p>
        {step.requiresText && (
          <div className="sf-tour-card-actions">
            <button
              type="button"
              className="button accent-button button-sm"
              disabled={!textReady}
              onClick={() => onAdvance(stepIndex + 1)}
            >
              Next step
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(overlay, portalRoot);
}
