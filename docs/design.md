# Design and accessibility

Videlity is a working creative studio for YouTube Shorts and long-form videos. Prioritize the active episode, its selected format, missing production inputs, reusable resources, and the state of real runs. Use English throughout. Keep integration implementation detail in Settings/setup and avoid distracting technical copy in the writing flow.

## Visual system

Use warm charcoal surfaces, coral/orange primary actions, mint status accents, and restrained violet/pink character colors. Typography distinguishes navigation, editorial titles, and dense production metadata. Preserve readable contrast; color alone must not communicate status. Use a responsive sidebar/navigation and forms that remain usable on narrow screens.

HeroUI supplies semantic interaction patterns. Motion enhances entry, feedback, selection, and changes in layout. Respect `prefers-reduced-motion`; remove large physical transforms when requested. Do not make content or controls depend on animation finishing.

## Interaction requirements

- Visible labels and focus indication for every control; icon-only actions have accessible names.
- Dialogs return focus to their trigger; Escape and keyboard traversal work.
- Save success, errors, empty/loading states, and unsaved edits are visible and announced where appropriate.
- Production progress reflects reported state. Never animate a fake generation percentage.
- Validation tells the owner which input needs attention and keeps the entered content.
- Confirm removal when it destroys useful data; handle resource references without leaving broken selections.
- Do not present sample data or browser-local workspace persistence; direct the creator to the authenticated Supabase workspace.
- External links use safe HTTPS URLs and open with appropriate opener isolation.
- Format, aspect ratio, and runtime remain visible; do not label all episodes as Shorts or display a fixed 9:16 badge for landscape videos.
- Switching format keeps entered storyboards and prompts. Invalid shorter runtimes require an explicit creator edit, not silent truncation.

## Browser review

Check the full create/edit/save/reload flow at desktop and phone widths. Verify no horizontal overflow, overlapping dialogs, clipped buttons, inaccessible drop zones, or unreadable storyboard rows. Test keyboard-only navigation and reduced motion. Record actual observations in [acceptance](acceptance.md); screenshots of a single landing view do not validate the editor.
