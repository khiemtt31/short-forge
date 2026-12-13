export const DEFAULT_SITE_URL = "https://videlity.vercel.app";

export const SITE_NAME = "Videlity";
export const SITE_TITLE = "Videlity · Oops Protocol Production Hub";
export const SITE_DESCRIPTION =
  "Videlity is the Oops Protocol creative production hub for YouTube Shorts and long-form videos—storyboards, cross-format Edit Hub bins, offline-first sync, rough-cut CapCut handoff, and AI scene workflows.";

function isLoopback(url: URL): boolean {
  return (
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

/**
 * Resolves the canonical public origin for metadata, robots.txt, sitemap.xml, and JSON-LD.
 * Falls back to the production Vercel URL when NEXT_PUBLIC_APP_URL is unset or invalid.
 */
export function getSiteUrl(rawUrl = process.env.NEXT_PUBLIC_APP_URL): string {
  const candidate = rawUrl?.trim();
  if (!candidate) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.username || parsed.password) return DEFAULT_SITE_URL;
    if (parsed.protocol !== "https:" && !isLoopback(parsed)) {
      return DEFAULT_SITE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export function getGoogleSiteVerification(
  rawToken = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
): string | undefined {
  const token = rawToken?.trim();
  if (
    !token ||
    /(?:your[-_ ]|placeholder|replace[-_ ]|example)/i.test(token)
  ) {
    return undefined;
  }
  return token;
}

export function buildJsonLd(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        name: SITE_NAME,
        alternateName: ["Videlity Studio", "Videlity · Oops Protocol"],
        url: siteUrl,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#app`,
        name: SITE_NAME,
        url: siteUrl,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        description: SITE_DESCRIPTION,
        inLanguage: "en",
      },
    ],
  };
}
