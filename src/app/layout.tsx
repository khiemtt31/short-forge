import type { Metadata, Viewport } from "next";
import {
  buildJsonLd,
  getGoogleSiteVerification,
  getSiteUrl,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
} from "@/lib/seo";
import "./globals.css";

const siteUrl = getSiteUrl();
const googleVerification = getGoogleSiteVerification();

export const viewport: Viewport = {
  themeColor: "#0F0F11",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: SITE_TITLE, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    "Videlity",
    "Oops Protocol",
    "YouTube Shorts production hub",
    "long-form YouTube workflow",
    "video storyboard studio",
    "CapCut handoff",
    "offline video workspace",
  ],
  authors: [{ name: SITE_NAME }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "productivity",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "/",
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  ...(googleVerification
    ? { verification: { google: googleVerification } }
    : {}),
};

const jsonLd = JSON.stringify(buildJsonLd(siteUrl)).replace(/</g, "\\u003c");

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd }}
        />
        <div className="sf-ambient-aura" aria-hidden="true">
          <span className="sf-aura-lobe sf-aura-lobe-a" />
          <span className="sf-aura-lobe sf-aura-lobe-b" />
          <span className="sf-aura-lobe sf-aura-lobe-c" />
        </div>
        {children}
      </body>
    </html>
  );
}
