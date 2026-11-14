# ShortForge

An English-only production hub for **Oops Protocol**: ideas, characters, reference assets, sourced facts, storyboards, Dreamina prompts, production handoffs, and returned results in one workspace.

Built with Next.js App Router, TypeScript, HeroUI, Motion, and Supabase. The hosted workspace is private to the configured owner. `/demo` uses isolated sample data in your browser.

## Run locally

Use Node.js 22.12 or newer within the Node 22 line and npm. From the repository root:

```sh
npm install
cp .virtual.env .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Review [`.virtual.env`](.virtual.env) before adding credentials. Empty Supabase configuration lets you explore the sample workspace; it does not connect to a cloud account. Follow [environment setup](docs/environment.md) and [database setup](docs/database.md) for the real workspace.

## ChatGPT Plus and Dreamina

The companion links your **separate ChatGPT session** to ShortForge through authenticated MCP tools. Prepare a brief here, brainstorm and execute in ChatGPT using your authorized Dreamina workflow, then report actual progress/results back to the app. Where the external session can transfer downloaded files, the companion can archive originals directly into private Supabase Storage and return durable resource IDs. [Connect the companion](docs/companion.md).

ChatGPT itself is not embedded. Hosted use of ChatGPT plan inference requires OpenAI access; having a Plus subscription alone does not provision that access. No OpenAI API key, ChatGPT cookies, or Dreamina credentials are collected by this repository. See [integration boundaries](docs/architecture.md#integration-boundaries).

## Verify changes

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

Run typecheck and build sequentially. [Acceptance evidence](docs/acceptance.md) distinguishes automated/local verification from Supabase, OAuth, ChatGPT, Dreamina, and public deployment checks.

## Deploy and maintain

- [Documentation index and SDLC](docs/README.md)
- [GitHub → Vercel deployment](docs/deployment.md)
- [Agent roles and handoffs](docs/agents.md)
- [Product requirements and acceptance criteria](docs/product.md)
- [Agile backlog](docs/backlog.md)
- [Operations and recovery](docs/operations.md)

The repository includes GitHub CI and project-local Codex roles. No deployment or provider account connection should be treated as complete until its credentialed acceptance checks have passed.
