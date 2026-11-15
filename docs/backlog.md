# Agile backlog

This is the living phase-one delivery ledger. Status meanings: **Implementing** = code/doc work in progress; **Verification** = integrated behavior awaits evidence; **Accepted** = stated acceptance evidence exists; **External setup** = owner/provider configuration still required; **Local verified** = implementation and local acceptance passed, while separately listed credentialed acceptance remains required. Update the row with the corresponding code/test/doc change.

| ID    | Outcome                                                           | Role                        | Acceptance reference                                    | Status         |
| ----- | ----------------------------------------------------------------- | --------------------------- | ------------------------------------------------------- | -------------- |
| SF-01 | Current stable Next.js, strict types, HeroUI/Motion shell         | Coordinator / Frontend      | P12; desktop/mobile smoke                               | Local verified |
| SF-02 | Owner Google sign-in, server checks, protected cloud workspace    | Backend                     | P01; owner/non-owner/manual + unit checks               | Local verified |
| SF-03 | Channel context and character continuity library                  | Frontend                    | P02/P06; save/reload and references                     | Local verified |
| SF-04 | Idea lifecycle and full episode execution editor                  | Frontend / Coordinator      | P03/P04; create/edit/duplicate/delete and invalid input | Local verified |
| SF-05 | Private resources, links/notes, upload/download/cleanup           | Backend / Frontend          | P05; storage isolation and cloud upload                 | Local verified |
| SF-06 | Reusable episode templates and validated JSON portability         | Frontend / Coordinator      | P07/P11; reset/import failure/export                    | Local verified |
| SF-07 | Production readiness, snapshot, queue/cancel and atomic results   | Backend                     | P09/P10; concurrency/replay/cancellation tests          | Local verified |
| SF-08 | Native OAuth consent, authenticated MCP, companion source/package | Integration                 | P08/P10; protocol/auth tests + real consent             | Local verified |
| SF-09 | Notification inbox and foreground progress refresh                | Frontend / Coordinator      | P10; reported completion/read state                     | Local verified |
| SF-10 | SDLC docs, role definitions, env template and GitHub CI           | Documentation / Coordinator | P12; consistency and clean CI                           | Local verified |
| SF-11 | Independent review, browser QA, regression fixes                  | QA / Reviewer               | All P01–P12; acceptance ledger                          | Local verified |
| SF-12 | Owner configures Supabase/Google, GitHub and Vercel               | Owner with runbook          | Public and credentialed checks                          | External setup |
| SF-13 | Owner links ChatGPT companion and executes real Dreamina handoff  | Owner / Integration         | Live run with accessible result and notification        | External setup |
| VD-01 | Checkpoint existing implementation before Videlity adaptation | Coordinator | Recovery commit `2082185`, private environment excluded | Accepted |
| VD-02 | Videlity branding and Shorts/long-form editing and templates | Frontend / Backend | P03/P04/P07/P13; format, timeline, scenes, persistence | Local verified |
| VD-03 | Compatible imports and format-aware companion | Coordinator / Integration | P08/P10/P11/P13; legacy v1, MCP validation and snapshot | Local verified |
| VD-04 | Integrated QA, independent review, docs and release evidence | QA / Reviewer / Coordinator | Lint, types, unit tests, build, browser auth gate | Verification |
| VD-05 | Remove demo routes, sample state, and browser workspace fallback | Coordinator / Frontend / Backend | Authenticated-only entry, empty first workspace, approved-account allowlist | Local verified |

## Definition of ready

A backlog item identifies the user outcome, affected contracts, file owner, acceptance criteria, and required provider access. Resolve unclear product decisions using the established scope before broadening the app.

## Definition of done

Code is integrated; relevant tests and required checks pass; affected browser flows work; reviewer findings are resolved; docs/runbooks match the implementation; evidence and remaining external setup are explicit. A feature is not accepted merely because a button exists or a route returns a stub response.

## Ongoing changes

After the initial release, track bugs with reproduction steps and expected behavior. Track enhancements with a concrete outcome and acceptance criteria. Preserve the owner's existing content, approved character assets, and integration choices. Dependency updates, migration changes, and provider API changes follow the same review and verification loop.

Local verification on 2026-11-08: strict lint, TypeScript, 101 automated tests (including both PostgreSQL migrations), and production build passed. Final browser evidence is in [acceptance](acceptance.md). SF-12 and SF-13 remain part of phase-one acceptance; they need owner account configuration and a real public deployment.

Videlity verification on 2026-11-14 is historical baseline evidence. The authenticated-only workspace verification on 2026-11-15 supersedes its demo/browser claims; current commands and remaining hosted checks are recorded in [acceptance](acceptance.md). Hosted migration, real companion consent/import, generation, and deployment remain external acceptance, not inferred from local tests.
