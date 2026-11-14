# Source audit: ShortForge → Videlity

## Confirmed scope — 2026-11-14

The owner confirmed **YouTube Shorts plus regular long-form YouTube videos**, with adaptation of the existing application rather than a full redesign. **Videlity** is the app name; **Oops Protocol** remains the channel. No other platform, paid inference API, automatic publishing, integration installation, or deployment was requested.

## Recovery point

`2082185` — `chore: checkpoint ShortForge before Videlity adaptation`

This commit captures the existing implementation before reimplementation (124 changed files). Private `.env` files and generated artifacts were excluded. A credential-pattern scan found only explicit synthetic environment-guard fixtures, not a production secret. The checkpoint is a source recovery point, not evidence of a live deployment or newly verified baseline.

## Findings and response

| Area | Existing constraint | Adaptation |
| --- | --- | --- |
| Domain | Only 9:16, duration/beat coordinates capped at 180 seconds | Explicit Shorts/long-form format, paired aspect ratio, format-aware duration and longer storyboards |
| Production | Exactly two prompts described as ten-second parts | Retain Shorts workflow; add ordered long-form scene prompts and external assembly guidance |
| Brief storage | 30,000-character snapshot ceiling | Bounded 120,000-character snapshots across demo, server, and additive SQL migration |
| Interface | Universal Short wording and hardcoded 9:16 badges | Videlity branding, video-neutral copy, creation/editing/filtering by format and actual ratios |
| Persistence | Existing v1 documents and ShortForge browser/storage keys | Read defaults for old Shorts; prefer new demo key with non-destructive legacy fallback; preserve cloud identifiers |
| Companion | Shorts-only workflow, names and packaging | Rebrand source/package and expose both formats without changing owner/OAuth authorization |
| Existing strengths | Owner-scoped server routes, RLS, CAS revisions, immutable briefs, terminal/replay protections, private upload ledger | Preserve these contracts; extend rather than rewrite working infrastructure |

Frontend, backend, and integration specialists inspected separate areas. QA and independent review verify the integrated result; exact executed commands and remaining checks belong in [acceptance](acceptance.md).

## Deliberate limits

- The app plans and hands off production; it does not render a whole long-form video in an HTTP request.
- ChatGPT Plus and Dreamina stay in the owner's separately authorized session. No API billing or embedded-session simulation is introduced.
- Private originals remain limited to 100 MiB per file. Larger masters can be linked from external storage; metadata is not a binary backup.
- Existing database/bucket names (`shortforge_auth_config`, `shortforge-assets`) are intentionally stable. Changing the deployment hostname still requires the existing OAuth audience/redirect reconfiguration.
- The legacy `shortforge:file-cleanup:…` browser keys remain stable so pending private-file cleanup is not stranded by the rebrand.
- Existing saved guidelines, prompts, run snapshots, notifications, and channel content are not rewritten. Historical text can still say ShortForge or describe the prior Shorts recipe.
- Version-one backups remain readable in Videlity. An older ShortForge build cannot read new long-form documents safely; an application rollback requires a compatible backup/data review, not a database reset.
- Hosted migration, owner/non-owner login, real companion consent, Dreamina generation, GitHub CI, and public deployment remain separate credentialed acceptance steps.
