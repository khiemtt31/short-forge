# Videlity documentation

This is the maintained implementation guide for phase one. Product behavior, code, tests, and these documents must change together. [Acceptance](acceptance.md) is the evidence ledger; a written requirement is not proof that a provider connection or deployment works.

## Start here

1. [Product scope and acceptance criteria](product.md)
2. [Channel bible and assumptions](channel-bible.md)
3. [Environment guide](environment.md) and [database setup](database.md)
4. [Companion setup](companion.md)
5. [CodeGraph guide](codegraph-guide.md)
6. [CodeGraph comparison report](codegraph-report.md)
7. [GitHub and Vercel deployment](deployment.md)

## Design and implementation

- [Visual architecture & use-case flows](visual-architecture.md)
- [Architecture and trust boundaries](architecture.md)
- [Architecture decisions](decisions.md)
- [Source audit and Videlity adaptation](source-audit.md)
- [Data model and migrations](database.md)
- [API contracts](api.md)
- [Design and accessibility](design.md)
- [Security](security.md)

## Delivery and maintenance

- [Agile backlog](backlog.md)
- [Agent roles and handoffs](agents.md)
- [Testing strategy](testing.md)
- [Acceptance evidence and manual checks](acceptance.md)
- [Operations, backup, and recovery](operations.md)
- [CodeGraph local code intelligence](codegraph-guide.md)
- [CodeGraph comparison report](codegraph-report.md)

## Current-state audit and Phase 2 roadmap

Phase 1 (`47ec07a`) is the current implemented application. Phase 2 specifications capture the owner-approved target architecture and are not yet implemented in source code:

- [Current-state audit (`00-CURRENT-STATE.md`)](development/00-CURRENT-STATE.md)
- [Phase 2 target architecture (`01-PHASE2-ARCHITECTURE.md`)](development/01-PHASE2-ARCHITECTURE.md)
- [Phase 2 data, hybrid storage, and sync spec (`02-PHASE2-DATA-AND-STORAGE-SPEC.md`)](development/02-PHASE2-DATA-AND-STORAGE-SPEC.md)
- [Phase 2 local daemon, CapCut handoff, and AI video spec (`03-PHASE2-DAEMON-AND-EDITOR-SPEC.md`)](development/03-PHASE2-DAEMON-AND-EDITOR-SPEC.md)

## SDLC loop

The owner chooses a concrete outcome and acceptance criteria. The coordinator inspects current code and agent configuration, assigns bounded work, and records decisions. Builders implement vertical behavior with useful tests and matching documentation. QA exercises the integrated app; an independent reviewer checks correctness and trust boundaries. The coordinator resolves findings and records final checks before delivery. Deployment then follows the runbook and credentialed acceptance sequence. Production defects enter the backlog with reproduction evidence and follow the same loop.

Use later updates for improvements and fixes; do not treat an untested provider, missing migration, or fake generation result as a completed phase-one feature.
