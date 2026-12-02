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

## 1.1 GitHub Actions CI/CD

The CI/CD is split into focused workflows:

- `.github/workflows/application-ci.yml` (`Application CI`) runs lint, Next.js type generation/typecheck, coverage, a high-severity dependency audit, a production build using synthetic non-routable cloud-shaped values, and browser acceptance.
- `.github/workflows/database-ci.yml` (`Database CI`) uses the official pinned `supabase/setup-cli@v3` action with Supabase CLI `3.1.0`, creates an ephemeral CLI configuration, resets a clean local database with every migration, lints it for database errors, runs the PostgreSQL migration tests, and—on `push` (or manual dispatch) to `main`—links the `production` environment project, logs a dry-run, and pushes pending migrations with `supabase db push --remote --yes`.
- `.github/workflows/production-migrations.yml` (`Production database migrations`) remains available for manual verified-commit dry-run/apply dispatches.

Application CI and Database CI run on pull requests, pushes to `main`, merge queues, and manual dispatch. Only `main` pushes/dispatches (after local Postgres validation passes) run the hosted Supabase deployment job.

Before using hosted migrations:

1. In **Settings → Environments**, create an environment named `production` (set `SUPABASE_PROJECT_REF` there).
2. Restrict `main` branch protection to require CI checks before merging.
3. Add these credentials in GitHub repository or `production` environment settings, never in source files:

   | Name | GitHub type | Purpose |
   | --- | --- | --- |
   | `SUPABASE_ACCESS_TOKEN` | Secret | Supabase personal access token for CLI management access |
   | `SUPABASE_DB_PASSWORD` | Secret | Database password for the target Supabase project |
   | `SUPABASE_PROJECT_REF` | Variable (or secret) | Project reference from the Supabase dashboard URL |

   `SUPABASE_PROJECT_REF` is not an application credential, so an environment variable is preferred; the workflow also accepts it as a secret for compatibility. Do not substitute `SUPABASE_SECRET_KEY`: that is the server-only companion key and is not a database deployment credential.

To deploy a migration, open **Actions → Production database migrations → Run workflow**, select `main`, check the required `I reviewed the migration and backup plan` confirmation, start the run, review the dry-run output, and approve the protected environment when prompted. The workflow never resets or pulls a production database. If the remote migration history does not match the committed files, stop and reconcile it deliberately before approving a push.

The local database job generates `supabase/config.toml` in the runner because this repository intentionally keeps the migration SQL authoritative without committing a version-specific local CLI configuration. The generated file is not used as application configuration and is not uploaded as an artifact. Dependabot opens weekly npm and GitHub Actions update pull requests; the normal verification jobs remain the merge gate.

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
