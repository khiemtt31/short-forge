import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getPublicEnv } from "@/lib/env";
import { assertOwnerUser } from "@/lib/server/auth";
import { getServerSupabase } from "@/lib/supabase/server";
import styles from "./consent.module.css";

export const metadata: Metadata = {
  title: "Authorize companion · Videlity",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";
const authorizationIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

function consentPath(id: string): string {
  return `/connect/consent?authorization_id=${encodeURIComponent(id)}`;
}

function safeProviderRedirect(value: string): string {
  const parsed = new URL(value);
  if (
    parsed.protocol !== "https:" &&
    !(
      parsed.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)
    )
  )
    throw new Error("The OAuth client returned an unsafe callback URL.");
  if (parsed.username || parsed.password)
    throw new Error("The OAuth callback cannot include credentials.");
  return parsed.href;
}

async function signIn(form: FormData) {
  "use server";
  const authorizationId = authorizationIdSchema.parse(
    form.get("authorization_id"),
  );
  const env = getPublicEnv();
  if (!env) redirect("/connect/consent?error=not_configured");
  const client = await getServerSupabase();
  const callback = new URL("/auth/callback", env.appUrl);
  callback.searchParams.set("next", consentPath(authorizationId));
  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callback.href,
      queryParams: { prompt: "select_account" },
    },
  });
  if (error || !data.url)
    redirect(`${consentPath(authorizationId)}&error=sign_in`);
  redirect(data.url);
}

async function decide(form: FormData) {
  "use server";
  const authorizationId = authorizationIdSchema.parse(
    form.get("authorization_id"),
  );
  const decision = z.enum(["approve", "deny"]).parse(form.get("decision"));
  const client = await getServerSupabase();
  const { data: account, error: accountError } = await client.auth.getUser();
  if (accountError || !account.user) redirect(consentPath(authorizationId));
  try {
    assertOwnerUser(account.user);
  } catch {
    redirect(`${consentPath(authorizationId)}&error=owner_only`);
  }
  // Re-read provider-validated details; no redirect URI or client identity is trusted from the form.
  const details =
    await client.auth.oauth.getAuthorizationDetails(authorizationId);
  if (details.error || !details.data)
    redirect(`${consentPath(authorizationId)}&error=expired`);
  if ("redirect_url" in details.data)
    redirect(safeProviderRedirect(details.data.redirect_url));
  if (details.data.user.id !== account.user.id)
    redirect(`${consentPath(authorizationId)}&error=owner_only`);
  const outcome =
    decision === "approve"
      ? await client.auth.oauth.approveAuthorization(authorizationId, {
          skipBrowserRedirect: true,
        })
      : await client.auth.oauth.denyAuthorization(authorizationId, {
          skipBrowserRedirect: true,
        });
  if (outcome.error || !outcome.data?.redirect_url)
    redirect(`${consentPath(authorizationId)}&error=consent`);
  redirect(safeProviderRedirect(outcome.data.redirect_url));
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden>
            V
          </span>{" "}
          Videlity
        </div>
        {children}
      </section>
    </main>
  );
}

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string; error?: string }>;
}) {
  const params = await searchParams;
  const parsed = authorizationIdSchema.safeParse(params.authorization_id);
  if (!getPublicEnv())
    return (
      <Frame>
        <span className={styles.eyebrow}>Companion setup</span>
        <h1>Connect after configuration.</h1>
        <p>
          Configure Supabase, the owner account, and your deployed app URL.
          Enable Supabase OAuth Server and point its authorization path to this
          page.
        </p>
        <div className={styles.buttons}>
          <Link className={styles.button} href="/">
            Return to Videlity
          </Link>
        </div>
      </Frame>
    );
  if (!parsed.success)
    return (
      <Frame>
        <span className={styles.eyebrow}>Companion authorization</span>
        <h1>Start from ChatGPT.</h1>
        <p>
          Add your Videlity MCP endpoint in ChatGPT Plugins. Its secure
          account linking flow will open this page with a valid authorization
          request.
        </p>
        <div className={styles.buttons}>
          <Link className={styles.button} href="/">
            Return to Videlity
          </Link>
        </div>
      </Frame>
    );
  const authorizationId = parsed.data;
  const client = await getServerSupabase();
  const { data: account, error: accountError } = await client.auth.getUser();
  let owner = false;
  if (account.user && !accountError) {
    try {
      assertOwnerUser(account.user);
      owner = true;
    } catch {
      /* Explicit owner-only screen below. */
    }
  }
  if (!owner)
    return (
      <Frame>
        <span className={styles.eyebrow}>Authorize your workspace</span>
        <h1>Sign in to Videlity.</h1>
        <p>
          Use the Google account configured as this workspace’s owner. This
          links your Videlity data to a separate ChatGPT session.
        </p>
        {account.user && (
          <p className={styles.error}>
            The current account cannot authorize this private workspace. Choose
            the owner account.
          </p>
        )}
        <form action={signIn}>
          <input
            type="hidden"
            name="authorization_id"
            value={authorizationId}
          />
          <div className={styles.buttons}>
            <Link className={styles.secondary} href="/">
              Cancel
            </Link>
            <button className={styles.button} type="submit">
              Continue with Google
            </button>
          </div>
        </form>
        <p className={styles.foot}>
          Your ChatGPT and Dreamina credentials stay with those services.
        </p>
      </Frame>
    );
  const { data, error } =
    await client.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data)
    return (
      <Frame>
        <span className={styles.eyebrow}>Authorization expired</span>
        <h1>Start the connection again.</h1>
        <p>
          This request expired or could not be verified. Return to ChatGPT and
          reconnect the Videlity MCP server. If it keeps happening, check the
          Supabase OAuth settings.
        </p>
        <div className={styles.buttons}>
          <Link className={styles.button} href="/">
            Return to Videlity
          </Link>
        </div>
      </Frame>
    );
  if ("redirect_url" in data) redirect(safeProviderRedirect(data.redirect_url));
  if (data.user.id !== account.user!.id)
    return (
      <Frame>
        <h1>Account mismatch.</h1>
        <p>Reconnect using this workspace’s verified owner account.</p>
      </Frame>
    );
  const callback = new URL(data.redirect_uri);
  return (
    <Frame>
      <span className={styles.eyebrow}>Your approval is required</span>
      <h1>Connect {data.client.name || "this client"}?</h1>
      <p>Allow this client to work with your Videlity workspace as you.</p>
      <span className={styles.account}>{account.user!.email}</span>
      {params.error && (
        <p className={styles.error}>
          Authorization did not finish. Review the request and try again, or
          deny access.
        </p>
      )}
      <div className={styles.permissions}>
        <p>This connection can:</p>
        <ul>
          <li>
            Read your channel, characters, Short and long-form episode drafts,
            scene plans and resources.
          </li>
          <li>Save episode drafts you ask it to edit.</li>
          <li>Read queued production briefs and report progress.</li>
          <li>
            Prepare private uploads, archive actual production files, and
            discard unfinished uploads.
          </li>
          <li>Return result links and completion or failure notifications.</li>
        </ul>
      </div>
      <p>
        Dreamina runs in your separate ChatGPT session. Long-form scenes may
        require multiple clips and separate assembly. This permission does not
        sign ChatGPT Plus into the hosted app or authorize YouTube publishing.
      </p>
      <p className={styles.destination}>
        Client callback: {callback.origin}
        <br />
        Requested identity scopes: {data.scope || "Account identity"}
      </p>
      <form action={decide}>
        <input type="hidden" name="authorization_id" value={authorizationId} />
        <div className={styles.buttons}>
          <button
            className={styles.secondary}
            name="decision"
            value="deny"
            type="submit"
          >
            Deny access
          </button>
          <button
            className={styles.button}
            name="decision"
            value="approve"
            type="submit"
          >
            Authorize companion
          </button>
        </div>
      </form>
      <p className={styles.foot}>
        You can revoke this connection from the Videlity settings or Supabase
        OAuth grant management.
      </p>
    </Frame>
  );
}
