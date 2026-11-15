# CodeGraph guide

This repository uses [CodeGraph](https://github.com/colbymchenry/codegraph) as
an optional development tool for local code intelligence. Its source index is
local: it indexes the Videlity source tree into a SQLite graph so a supported
coding agent can answer cross-file questions with fewer file-by-file searches.

CodeGraph is **not** part of the deployed Next.js request path. In particular,
it must not replace or be merged into Videlity's authenticated `/api/mcp`
companion endpoint. Videlity's MCP server exposes owner-scoped production
operations; CodeGraph's MCP server exposes local source context to a developer's
coding agent.

## What is installed

The root `package.json` includes `@colbymchenry/codegraph` as a development
dependency. The lockfile currently resolves version `1.6.2`. It is a CLI and
library package; this project uses the CLI through npm scripts:

```sh
npm install
npm run codegraph:init
npm run codegraph:status
```

`codegraph:init` creates `.codegraph/` and builds the initial index. The
directory contains a local SQLite database and is ignored by Git. Do not copy
it into `public/`, Supabase Storage, browser storage, logs, or a deployment
artifact.

The package is local tooling only, so it is not imported by client components,
API routes, server actions, or the production build.

CodeGraph's CLI reports that anonymous usage telemetry is enabled by default.
It does not include source code, paths, or symbol names, but disable it for this
project if that is not desired:

```sh
npm exec -- codegraph telemetry off
```

## Daily use

The useful project commands are:

| Command | Purpose |
| --- | --- |
| `npm run codegraph:init` | Create or initialize the local graph and index the project |
| `npm run codegraph:status` | Show graph/index statistics and health |
| `npm run codegraph:sync` | Incrementally reconcile changes when a manual sync is needed |
| `npm run codegraph:explore -- "question"` | Explore relevant symbols, source, and call paths |

Examples:

```sh
npm run codegraph:explore -- "How does companion authentication reach the MCP route?"
npm run codegraph:explore -- "What calls createCompanionServer?"
npm exec -- codegraph query "createCompanionServices"
npm exec -- codegraph impact "authenticateCompanion"
```

When a supported agent starts CodeGraph with `codegraph serve --mcp`, its
watcher keeps the index current after a short debounce. Run
`npm run codegraph:status` if results appear stale, and use
`npm run codegraph:sync` when the watcher is unavailable or a script needs a
fresh index before querying.

## Connect a coding agent

Installing the npm package does not modify agent configuration. Agent wiring is
an explicit, user-level action because it can update files under the home
directory:

```sh
npm exec -- codegraph install --target=auto --location=global --yes
```

The installer can configure supported agents such as Codex CLI, OpenCode,
Claude Code, Cursor, and others. Restart the agent after installation, then
initialize this project from its root:

```sh
cd /path/to/short-forge
npm run codegraph:init
```

For OpenCode only, keep the configuration scoped to this repository:

```sh
npm exec -- codegraph install --target=opencode --location=local --yes
```

Use `--target` to select agents explicitly instead of `auto`. Review the
installer's proposed changes before accepting them. To remove only agent
configuration while retaining the CLI, use the upstream uninstall option
`codegraph uninstall --keep-cli`; project indexes are separate and can be
removed with `codegraph uninit`.

If an agent does not support the installer, configure its local stdio MCP
server with the equivalent command:

```json
{
  "mcpServers": {
    "codegraph": {
      "type": "stdio",
      "command": "codegraph",
      "args": ["serve", "--mcp"]
    }
  }
}
```

The exact configuration format varies by agent. Prefer the upstream installer
and its current documentation over copying this example unchanged.

## Security and trust boundaries

- CodeGraph is local-first, but its graph contains source structure and may
  return source snippets to the connected coding agent. Treat the local
  database as sensitive.
- Anonymous telemetry is separate from the source index. Disable it with
  `npm exec -- codegraph telemetry off` when local-only operation is required.
- Do not expose CodeGraph through a public HTTP route, Vercel function, or the
  Videlity companion MCP endpoint.
- Do not place privileged Supabase keys, OAuth tokens, ChatGPT cookies, or
  Dreamina credentials in CodeGraph configuration or agent storage.
- Do not commit `.codegraph/`; it is intentionally ignored in `.gitignore`.
- CodeGraph is an aid for navigation, not proof that a change is correct.
  Continue to run the repository's lint, typecheck, tests, and production build.

## Updating and troubleshooting

The installed version is controlled by `package.json` and `package-lock.json`.
Update it deliberately, review the upstream changelog, and run:

```sh
npm install
npm run codegraph:init
npm run codegraph:status
npm exec -- codegraph telemetry off
npm run lint
npm run typecheck
npm run test:unit
npm run build
```

If the index is locked, first check for another active CodeGraph process with
`npm exec -- codegraph status`. Stop only the process you own, then retry the
command. For a stale lock that remains after a crash, consult
`npm exec -- codegraph unlock --help` before removing anything.

For the complete and version-specific command reference, see the
[upstream README](https://github.com/colbymchenry/codegraph#readme).
