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
| `OWNER_EMAIL`                          | Owner authorization           | Your Google account email                                             | Server only                              |
| `NEXT_PUBLIC_APP_URL`                  | Auth redirects and deployment | `http://localhost:3000` locally; stable HTTPS origin after deployment | Public origin                            |
| `SUPABASE_SECRET_KEY`                  | Companion server operations   | Supabase API Keys → Secret key                                        | Server only; privileged                  |

Use the publishable key in the public variable and the secret key only in the server variable. The checker rejects an explicit `sb_secret_` key or a legacy JWT identifying itself as `service_role` in the public field. A secret accidentally exposed through a `NEXT_PUBLIC_` variable must be rotated, not merely renamed. This project does not need `OPENAI_API_KEY`, ChatGPT passwords/cookies, or Dreamina cookies. Google OAuth client credentials are configured inside Supabase's Google provider settings.

## Cloud prerequisites

1. Create a Supabase project, apply all [migrations](database.md), and set `shortforge_auth_config.owner_email` to the same value as `OWNER_EMAIL` through the SQL editor. The database denies access until this owner mapping exists. Existing installations retain their tables/bucket and apply only the pending additive migration.
2. Enable Google in Supabase Auth. Configure a Google OAuth client with the Supabase callback URL. Add your account as an allowed test user if the Google consent app is in testing.
3. Set Supabase Site URL and allowed redirects. Local callback: `http://localhost:3000/auth/callback`. Production callback: your exact HTTPS origin plus `/auth/callback`.
4. Set the variables above and restart `npm run dev`.
5. Sign in as the configured owner, then run the [cloud acceptance checks](acceptance.md#credentialed-cloud-checks).

## Companion prerequisites

Use Supabase asymmetric JWT signing keys (ES256 or RS256). Enable native OAuth Server and dynamic client registration, configure `/connect/consent`, set the exact MCP resource audience, and activate the custom access-token hook. The companion requests the standard `email` identity scope and checks the verified owner through OAuth UserInfo after cryptographic JWT validation. Legacy HS256 signing is rejected because its verification fallback uses an account endpoint that OAuth-client tokens cannot access. These are Supabase dashboard/SQL settings, not additional environment secrets. See [companion setup](companion.md).

## Vercel environments

Set variables in Vercel Project Settings → Environment Variables. Use separate Supabase projects and origins for Production and Preview where practical. Do not grant arbitrary preview branches production secrets or wildcard OAuth access. `NEXT_PUBLIC_*` values are compiled into browser assets, so changing them requires a new build/deployment. `.env.local` stays on your machine and is not uploaded to GitHub.

No configuration file silently marks a provider connected. Missing settings produce setup/authorization states. A cloud error must not fall back to sample data and appear saved.

## Build-time validation

`predev` and `prebuild` run the environment guard in development and production mode respectively. The guard uses Next.js environment-file precedence and variable expansion, including `.env.production.local` and `.env.production`, before browser assets compile. A misplaced privileged public key fails the build without printing its value. Empty configuration intentionally permits the isolated demo; use `npm run env:check -- --require-cloud` or `--require-companion` for strict setup validation. Shape validation does not prove provider access.
