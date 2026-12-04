# Agent roles and delivery workflow

The repository's primary instructions are in `AGENTS.md`. Project-local Codex role declarations are in `.codex/config.toml`; their instruction layers live in `.codex/agents/`. They inherit the user's chosen model, permissions, and approval settings. Project configuration takes effect only when the client trusts/loads the project. These files do not create always-running background agents.

The configuration follows the current [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference): each `[agents.<name>]` declares a description and `config_file`; role files provide `developer_instructions`. No machine-local credentials or model overrides are committed.

| Role        | Responsibility                                                                                                                      | Required handoff                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Coordinator | Inspect requirements/configuration, choose shared contracts, assign ownership, integrate, resolve findings, record release evidence | Scope, contract, file ownership, integrated commands/results, outstanding dependencies                 |
| Frontend    | English-only workflows, HeroUI/Motion, responsive accessibility, persistence/error/unsaved states                                   | Changed behavior/files, browser evidence, relevant tests, UI limitations                               |
| Backend     | Supabase schema/RLS, owner sessions, validation, private files, revisions, atomic run state                                         | Migration impact, API contract, authorization/concurrency tests, setup changes                         |
| Integration | Native OAuth, MCP tools, ChatGPT companion packaging, external provider boundary                                                    | Verified official contracts, auth/data flow, tool tests, credentialed setup requirements               |
| QA          | Exercise acceptance criteria independently in integrated code and real browser                                                      | Reproduction steps, exact checks, defects, evidence, untested boundaries                               |
| Reviewer    | Independent correctness/security/maintainability review                                                                             | Actionable findings with exact paths/lines and severity, or explicit no-findings statement plus limits |

## Working agreement

1. Read current `AGENTS.md`, the relevant requirements, and any deeper configuration before planning or coding.
2. The coordinator defines a vertical outcome and shared API/data contracts, then assigns disjoint files. Do not edit another agent's owned files without coordination.
3. Builders keep user scope intact, update relevant docs/backlog, and test meaningful failure cases. Dependent migrations/edits proceed sequentially.
4. QA tests the integrated result; the reviewer inspects it independently. Return findings to the responsible builder, then verify the correction.
5. The coordinator runs final required checks and records evidence in [acceptance](acceptance.md). Unless the user explicitly asks to stay local-only, the coordinator automatically commits verified code or feature documentation updates with Conventional Commits on a descriptive branch, pushes to `origin`, opens a PR, waits for required GitHub CI checks, and merges to `main`. Provider account access, live deployment, and real video creation are reported only after observing them.

## Reusable work prompt

> Read `AGENTS.md`, the relevant docs, and the current backlog. Implement [concrete outcome] with bounded specialist subagents. Assign clear file ownership, preserve existing decisions, add useful unit tests, and update documentation. Use QA and independent review before completion. Integrate fixes, run lint/typecheck/tests/build sequentially where required, exercise the changed browser flows, and then auto-commit and push via a PR into `main` once CI passes, reporting exact evidence plus any credentialed checks still pending.

Subagents share the workspace unless a separate worktree is explicitly created. More parallelism is not a substitute for clear contracts. Do not claim future maintenance will happen merely because these role files exist; each future change needs an actual invocation or an explicitly configured automation.
