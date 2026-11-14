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
      <body>{children}</body>
    </html>
  );
}
