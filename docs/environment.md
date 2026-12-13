# Environment setup

`.virtual.env` is the committed, annotated template. Next.js does not load that filename. Copy it to `.env.local` and configure your own values. Actual `.env*` files are ignored by Git. Never paste real credentials into the template, documentation, issue reports, or chat.

```sh
cp .virtual.env .env.local
npm run env:check
```

The shape check never prints values. Use `npm run env:check -- --require-cloud` to fail when cloud settings are incomplete, or `--require-companion` to require the server secret too. This checks local configuration shape, not live provider access.

| Variable                               | Required for                  | Where to obtain it                                                    | Exposure                                 |
| -------------------------------------- | ----------------------------- | --------------------------------------------------------------------- | ---------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Cloud workspace               | Supabase project API settings                                         | Public project URL                       |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Cloud workspace               | Supabase API Keys → Publishable key                                   | Browser-safe key; RLS is still mandatory |
| `OWNER_EMAIL`                          | Approved-account authorization | One or more verified Google emails, comma-separated                    | Server only                              |
| `NEXT_PUBLIC_APP_URL`                  | Auth redirects and deployment | `http://localhost:3000` locally; stable HTTPS origin after deployment | Public origin                            |
| `SUPABASE_SECRET_KEY`                  | Companion server operations   | Supabase API Keys → Secret key                                        | Server only; privileged                  |
| `GEMINI_API_KEY`                       | Optional Phase 2 Veo API      | Google AI Studio / Gemini API (leave blank to use Flow/Veo browser handoff without API billing) | Server only; optional                    |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | Optional Google Search Console | Google Search Console HTML tag verification token (`content="..."` value) | Public verification token; optional      |

Use the publishable key in the public variable and the secret key only in the server variable. The checker rejects an explicit `sb_secret_` key or a legacy JWT identifying itself as `service_role` in the public field. A secret accidentally exposed through a `NEXT_PUBLIC_` variable must be rotated, not merely renamed. This project does not need `OPENAI_API_KEY`, ChatGPT passwords/cookies, or Dreamina cookies. Google OAuth client credentials are configured inside Supabase's Google provider settings. For the optional Local Companion Daemon (`npm run daemon`), set `VIDELITY_APP_URL` or pass `--app-url=<origin>` alongside loopback defaults.

## Cloud prerequisites

1. Create a Supabase project, apply all [migrations](database.md), and set `shortforge_auth_config.owner_email` to the same comma-separated value as `OWNER_EMAIL` through the SQL editor. The database denies access until this approved-account mapping exists. Existing installations retain their tables/bucket and apply only the pending additive migration.
2. Enable Google in Supabase Auth. Configure a Google OAuth client with the Supabase callback URL. Add your account as an allowed test user if the Google consent app is in testing.
3. Set Supabase Site URL and allowed redirects. Local callback: `http://localhost:3000/auth/callback`. Production callback: your exact HTTPS origin plus `/auth/callback`.
4. Set the variables above and restart `npm run dev`.
5. Sign in as one of the approved accounts, then run the [cloud acceptance checks](acceptance.md#credentialed-cloud-checks).

## Companion prerequisites

Use Supabase asymmetric JWT signing keys (ES256 or RS256). Enable native OAuth Server and dynamic client registration, configure `/connect/consent`, set the exact MCP resource audience, and activate the custom access-token hook. The companion requests the standard `email` identity scope and checks an approved account through OAuth UserInfo after cryptographic JWT validation. Legacy HS256 signing is rejected because its verification fallback uses an account endpoint that OAuth-client tokens cannot access. These are Supabase dashboard/SQL settings, not additional environment secrets. See [companion setup](companion.md).

## Vercel environments

Set variables in Vercel Project Settings → Environment Variables. Use separate Supabase projects and origins for Production and Preview where practical. Do not grant arbitrary preview branches production secrets or wildcard OAuth access. `NEXT_PUBLIC_*` values are compiled into browser assets, so changing them requires a new build/deployment. `.env.local` stays on your machine and is not uploaded to GitHub.

No configuration file silently marks a provider connected. Missing settings produce setup/authorization states. A cloud error must not fall back to sample data or browser persistence and appear saved.

## GitHub Actions migration credentials

Application variables and migration credentials have separate boundaries. The CI build uses synthetic values and has no Supabase access. The protected production environment for the migration workflow requires:

- `SUPABASE_ACCESS_TOKEN` — a Supabase personal access token, stored as a GitHub secret.
- `SUPABASE_DB_PASSWORD` — the target project's database password, stored as a GitHub secret.
- `SUPABASE_PROJECT_REF` — the project reference from the Supabase dashboard URL, preferably a GitHub environment variable.

These values are used only by the hosted migration deployment jobs (`Database CI` `deploy` on pushes/dispatches to `main` and manual `Production database migrations` runs). On GitHub (`khiemtt31/short-forge`), the `production` environment defines `SUPABASE_PROJECT_REF` (`mrvlgbzsfzecgjmmldfi`), `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` are configured as repository secrets, and required environment reviewer rules return HTTP 422 on GitHub Free for private repositories. Do not put them in `.virtual.env`, `NEXT_PUBLIC_*` variables, browser storage, logs, or commits. `SUPABASE_SECRET_KEY` is a different server-only application credential and must not be used in place of `SUPABASE_DB_PASSWORD`.

## Build-time validation

`predev` and `prebuild` run the environment guard in development and production mode respectively. The guard uses Next.js environment-file precedence and variable expansion, including `.env.production.local` and `.env.production`, before browser assets compile. A misplaced privileged public key fails the build without printing its value. Production builds always require cloud configuration; development can show the sign-in/setup boundary without opening workspace data. Shape validation does not prove provider access.
