# GitHub → Vercel deployment

The intended topology is a GitHub repository connected to a Vercel project and a Supabase project. A public HTTPS URL serves the app; application authorization protects the owner data. No repository remote, deployment URL, provider connection, or migration should be assumed to exist until observed.

## 1. Prepare the source

```sh
npm ci
npm run lint
npm run typecheck
npm run test:coverage
npm run build
git status --short
```

Review staged files before committing. `.virtual.env` is safe to include with empty placeholders; `.env.local`, secret keys, `.vercel`, generated plugin archives, and browser artifacts are excluded. Keep `package-lock.json` committed. Push to your chosen GitHub repository when ready. If creating a repository manually, set `main` as the production branch.

## 2. Prepare Supabase

Apply all migrations in order and configure Google owner sign-in using [database](database.md) and [environment](environment.md). Existing installations add only the pending Videlity migration; preserve storage/table names. Prepare a separate development/preview project if previews will access real data. Do not attach untrusted fork previews to production secrets.

## 3. Import into Vercel

In Vercel, select **Add New → Project**, import the GitHub repository, and choose the Next.js framework preset. The repository root is the app root. Use Node.js 22, the lockfile-driven npm install, and `npm run build`; keep Vercel's automatic Next.js output handling. No static export setting is required or supported for the authenticated API/MCP features.

Set the variables from `.virtual.env` under the appropriate Production/Preview environments. Choose the stable production origin for `NEXT_PUBLIC_APP_URL`. Deploy, then add the final `/auth/callback` URL to Supabase's redirect allowlist. If the assigned origin changed, update the environment value and redeploy.

Vercel's [GitHub integration](https://vercel.com/docs/git/vercel-for-github) handles builds and preview/production deployments. CI does not need a Vercel token or a second deployment workflow. Configure branch protection to require the CI verification job before merging.

## 4. Enable the companion

Complete [companion setup](companion.md): OAuth server, DCR, asymmetric signing keys, consent path, standard `email` scope, exact audience configuration, access-token hook, and ChatGPT custom MCP connection. Reconnect/re-authorize after changing the production origin or token audience. Do not assume Vercel deployment protection permits ChatGPT to reach the MCP endpoint; test the public HTTPS endpoint without a Vercel dashboard session. Keep owner authentication inside the application.

## 5. Accept the release

Run every credentialed/public check in [acceptance](acceptance.md), including owner vs non-owner access, private file upload/download, stale writes, real companion consent, callback handling, and a real Dreamina run. Record the deployment URL, commit, environment, and results. An HTTP 200 on the homepage alone does not prove the production workflow.

## Rollback

Use Vercel's previous known-good deployment for application rollback. Database changes require their own compatible plan: avoid destructive migrations, keep backups, and inspect whether the earlier app understands the current schema. Never reset the production database to roll back a UI change. Revalidate OAuth metadata/audience if the canonical origin changes.
