type PublicEnv = {
  supabaseUrl: string;
  publishableKey: string;
  appUrl: string;
};
type ServerEnv = PublicEnv & {
  ownerEmail: string;
  ownerEmails: string[];
  secretKey: string | undefined;
  geminiApiKey: string | undefined;
};

function isPlaceholder(value: string | undefined): boolean {
  return (
    !value ||
    /(?:your[-_ ]|placeholder|replace[-_ ]|change[-_ ]|example\.com|\.\.\.)/i.test(
      value,
    )
  );
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseApprovedEmails(value: string | undefined): string[] {
  return [
    ...new Set(
      (value || "")
        .split(/[,\n;\s]+/)
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export function isPrivilegedPublicKey(value: string): boolean {
  if (/^sb_secret_/i.test(value)) return true;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(
      atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: unknown };
    return payload.role !== "anon";
  } catch {
    return true;
  }
}

export function getPublicEnv(): PublicEnv | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  if (
    isPlaceholder(supabaseUrl) ||
    isPlaceholder(publishableKey) ||
    isPrivilegedPublicKey(publishableKey!)
  )
    return null;
  try {
    const supabase = new URL(supabaseUrl!);
    const app = new URL(appUrl);
    if (
      (supabase.protocol !== "https:" && !isLoopback(supabase)) ||
      (app.protocol !== "https:" && !isLoopback(app))
    )
      return null;
    if (supabase.username || supabase.password || app.username || app.password)
      return null;
    return {
      supabaseUrl: supabase.origin,
      publishableKey: publishableKey!,
      appUrl: app.origin,
    };
  } catch {
    return null;
  }
}

function isLoopback(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

export function isCloudConfigured(): boolean {
  return getPublicEnv() !== null;
}

export function requireServerEnv(): ServerEnv {
  const publicEnv = getPublicEnv();
  const ownerEmails = parseApprovedEmails(process.env.OWNER_EMAIL);
  if (
    !publicEnv ||
    !ownerEmails.length ||
    ownerEmails.some((email) => isPlaceholder(email) || !emailPattern.test(email))
  )
    throw new Error("Videlity cloud configuration is incomplete.");
  const candidate = process.env.SUPABASE_SECRET_KEY;
  const geminiCandidate = process.env.GEMINI_API_KEY;
  return {
    ...publicEnv,
    ownerEmail: ownerEmails[0],
    ownerEmails,
    secretKey: isPlaceholder(candidate) ? undefined : candidate,
    geminiApiKey: isPlaceholder(geminiCandidate) ? undefined : geminiCandidate,
  };
}
