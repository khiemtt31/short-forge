import type { RoughCutClip } from "@/lib/domain";

/** Immutably patch one item in an id-keyed list. */
export function updateItemById<T extends { id: string }>(
  items: readonly T[],
  id: string,
  patch: Partial<T>,
): T[] {
  return items.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

/** Immutably replace one item in an id-keyed list. */
export function replaceItemById<T extends { id: string }>(
  items: readonly T[],
  nextItem: T,
): T[] {
  return items.map((item) => (item.id === nextItem.id ? nextItem : item));
}

/**
 * Remove an item by id after optional user confirmation.
 * Returns `null` if the user cancels confirmation so callers can bail early.
 */
export function removeItemWithConfirm<T extends { id: string }>(
  items: readonly T[],
  id: string,
  confirmMessage: string | false | null | undefined,
): T[] | null {
  if (confirmMessage && !window.confirm(confirmMessage)) return null;
  return items.filter((item) => item.id !== id);
}

/** Toggle membership of an ID in an immutable string array. */
export function toggleIdInList(ids: readonly string[], id: string): string[] {
  return ids.includes(id)
    ? ids.filter((value) => value !== id)
    : [...ids, id];
}

/** Compute the end timestamp (ms) after the last clip on a rough-cut track. */
export function nextTrackStartMs(
  clips: readonly RoughCutClip[],
  track: RoughCutClip["track"],
): number {
  return clips
    .filter((clip) => clip.track === track)
    .reduce(
      (maxEnd, clip) =>
        Math.max(
          maxEnd,
          clip.timelineStartMs + Math.max(0, clip.outMs - clip.inMs),
        ),
      0,
    );
}

/** Bound a clip duration in milliseconds within schema limits (12 hours max). */
export function clampRoughCutDurationMs(
  durationMs: number | undefined,
  fallbackMs: number,
): number {
  if (typeof durationMs === "number" && durationMs > 0) {
    return Math.min(durationMs, 43200000);
  }
  return Math.max(1, fallbackMs);
}

/** Build a filesystem-safe lowercase slug from an episode title. */
export function safeSlug(title: string, fallback = "episode"): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || fallback
  );
}

/** Parse a non-negative integer from an input string, defaulting to 0. */
export function parseNonNegInt(value: string): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}
