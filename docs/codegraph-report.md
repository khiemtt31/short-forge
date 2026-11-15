# CodeGraph comparison report

## Scope

CodeGraph is enabled for this repository as a local developer and coding-agent
tool. It is not part of the deployed Next.js application and does not replace
Videlity's authenticated `/api/mcp` companion server.

This report compares the practical workflow with CodeGraph enabled versus the
normal file-search workflow without it. The comparison is intentionally
repository-specific and qualitative; it is not a claim of a controlled
benchmark or a guarantee about every repository.

## Comparison table

| Scenario | With CodeGraph | Without CodeGraph | Recommendation |
| --- | --- | --- | --- |
| Understand a cross-file request flow | One `codegraph_explore` query returns relevant source, call paths, and blast-radius hints. The local authentication-flow query found **32 symbols across 4 files**. | Search terms must be found first, then several source files must be opened and connected manually. | **Use CodeGraph** |
| Locate a symbol and its callers | `codegraph query`, `codegraph explore`, or the MCP `codegraph_explore` tool returns indexed definitions and related references. | `grep`/editor search finds textual matches but cannot reliably distinguish definitions, callers, tests, or dynamic dispatch. | **Use CodeGraph** |
| Assess refactor impact | `codegraph impact authenticateCompanion` returned **6 affected symbols**, including the route and related tests. | Search and test inspection provide a useful approximation but require manual dependency tracing and can miss indirect edges. | **Use CodeGraph before editing** |
| Small, isolated one-file edit | The index adds little value when the target file and exact line are already known. | Direct file reading is simpler and has no index freshness concern. | **Skip or use optionally** |
| Read docs, configuration, environment templates, or SQL | These may be outside the useful source-graph workflow, and secrets/config semantics still require direct inspection. | Direct reading is the normal and safer approach. | **Do not depend on CodeGraph** |
| Query immediately after a burst of edits | The MCP watcher normally auto-syncs; `codegraph status` or `codegraph sync` can confirm freshness. | There is no index to become stale, so direct reads show the current files. | **Use CodeGraph, then check freshness** |
| CI, production build, or deployment | Indexing adds local work and does not validate runtime behavior, credentials, migrations, or deployment. | Lint, typecheck, tests, and build remain the actual verification path. | **Do not run CodeGraph in the build by default** |

## Local evidence

The following checks were run against this repository:

```text
CodeGraph version: 1.6.2
Index: 81 files, 856 nodes, 2,682 edges
Status: index up to date
Explore: 32 symbols across 4 files for the companion authentication flow
Impact: 6 affected symbols for authenticateCompanion
MCP handshake: codegraph_explore advertised successfully
Sync: already up to date
Telemetry: disabled
```

As a simple lexical baseline, recursive `grep` for the three flow symbols
(`authenticateCompanion`, `isAllowedMcpOrigin`, and `createCompanionServer`)
matched **31 lines across 9 source files**. That baseline is useful for
finding text, but it does not produce CodeGraph's resolved call paths or
impact relationships.

## Recommended workflow

1. For architecture, flow, callers, or refactor questions, ask the agent to
   use `codegraph_explore` first.
2. For a known small file or a non-source artifact, read it directly.
3. After edits, let the watcher catch up or run `npm run codegraph:sync`.
4. Always run the repository verification commands; CodeGraph does not replace
   linting, typechecking, tests, browser checks, or builds.

## Limitations

- The graph is best-effort and can lag edits briefly.
- Ambiguous or dynamic code may still require direct source inspection.
- The local database contains source-derived structure and should remain
  private; `.codegraph/` is ignored by Git.
- CodeGraph does not prove authorization, data isolation, provider access,
  generated output, or deployment success.
