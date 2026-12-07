import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Videlity · Oops Protocol", template: "%s · Videlity" },
  description:
    "The creative command center for Oops Protocol YouTube Shorts and long-form videos. From the first spark to the final frame.",
  robots: { index: false, follow: false },
  applicationName: "Videlity",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body>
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
