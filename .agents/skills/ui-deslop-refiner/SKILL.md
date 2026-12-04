---
name: ui-deslop-refiner
description: >-
  Remove AI UI slop and AI code smells to refine clean, high-contrast,
  ergonomic UI/UX and modular React/CSS code. Synthesizes published guidelines
  from web-design-guidelines (vercel-labs), deslop-skills, ui-ux-pro-max,
  and clean-code refactoring rules.
---

# UI Deslop & Clean-Code Refinement Skill

Apply this skill whenever auditing or refactoring Videlity UI components and CSS.

## 1. Remove Visual "AI Slop" & Simplify UI/UX

- **Kill decorative filler chrome:** Remove fake waveforms, floating sticker cards, decorative orbital rings, star/spark glyph spam (`✳`), promotional hero billboards inside logged-in tools, and redundant `ALL CAPS EYEBROW` banners where a plain heading or count suffices.
- **Flatten cardception:** Avoid cards nested inside cards inside cards. Prefer clean hairline dividers, subtle spacing shifts, or compact grouped panels.
- **Progressive disclosure over wall-of-fields:** Keep primary editing & actions clean and immediately scannable; group secondary metadata/advanced controls cleanly (`<details className="sf-details">`) without hiding test-asserted controls.
- **Remove dead CSS & magic hex proliferation:** Consolidate repeated colors into semantic tokens in `src/app/globals.css`, delete orphaned rules (such as legacy `.demo-banner*` blocks), and minimize inline `style={{ ... }}` objects to truly dynamic runtime percentages/user swatches.

## 2. Web Design Guidelines (Focus, Touch, Contrast, Typography)

- **WCAG AA contrast (>= 4.5:1):** Never leave low-contrast muted text (`#747e6f` on `#151715`/`#1d201d`). Keep all readable copy and subtle labels at >= 4.5:1 contrast.
- **Focus & Keyboard:** Preserve visible `:focus-visible` outlines (`outline: 2px solid var(--sf-coral); outline-offset: 4px`), never strip focus rings without an equivalent, and keep roving `tabIndex` / dialog `Escape` traps intact.
- **Touch targets & responsiveness:** Set `touch-action: manipulation` on interactive controls, expand coarse/mobile tap targets to >= 44px (`@media (pointer: coarse)` / `max-width: 760px`), and set `overscroll-behavior: contain` on `.sf-dialog` and `.sf-sidebar`.
- **Typography & numbers:** Use `font-variant-numeric: tabular-nums` on durations, frame timings, counters, and progress bars; `text-wrap: balance` on major headings; typographic `…` (`U+2026`) instead of `...`; and curly quotes `“ ”` in prose.

## 3. Clean Code & AI-Smell Refactoring

- **Decompose god files:** Break oversized files (such as `episodes.tsx` at 2,500+ lines) into small, single-responsibility modules while preserving existing barrel exports so all callers and tests keep importing unchanged.
- **Eliminate duplicated CRUD & state boilerplate:** Extract shared pure helpers (e.g., list item update/filter-with-confirm, localStorage cleanup queue helpers) instead of repeating inline `.map`/`.filter` + `window.confirm` blocks everywhere.
- **Shallow nesting & honest errors:** Use early returns, keep existing dirty-draft recovery & abort/unmount guards intact, strip obvious "AI narrating syntax" comments, and preserve every meaningful "why" comment.

## 4. Non-Negotiable Videlity Test & Route Contracts

Never rename, hide behind unexpanded toggles, or break any of these contracts:
- `Welcome`: button `Sign in with Google`, footnote `Approved Google account · Private Supabase workspace · Your ChatGPT Plus session` (`{ exact: true }`).
- `Overview`: `<h1>` matching `/Plan the next/`, `New idea` button, `EmptyState` action when empty.
- `Navigation & Shell`: `#studio-navigation` focus trap + `Escape` restoring focus to `[aria-label="Open navigation"]`, topbar `Daemon ready`, `Sync now`, `Refresh workspace`, `Notifications`.
- `EpisodeEditor` & `Ideas`: format `Format` filter in Ideas, `Dreamina prompts` tab (keeping `Dreamina Part 1 prompt`, `Scene 1 label`, `Scene 1 prompt`, `Add scene prompt`, `Remove scene prompt 1`, `Add AI scene`, `AI scene 1 provider`, `AI scene 1 prompt`, `Log take`, `Check Veo status`, `Generate via Gemini Veo API`, `Pick winner`, `Winning take`), `Rough cut & CapCut` tab, `Video format`, `Duration in seconds`, `Save episode`, `Queue production`, `● Unsaved changes`, `All changes saved`.
- `EditHub`: `Filter by edit bin` group, exact label `Format scope`, `Default format scope`, `Storage tier`, `Search edit hub assets`.
- `Settings`: `Channel name`, `Save channel profile`, `● Unsaved profile changes`, `Export unsaved profile draft`.
