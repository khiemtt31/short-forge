import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ShortForge · Oops Protocol", template: "%s · ShortForge" },
  description:
    "The creative command center for Oops Protocol. From the first spark to the final Short.",
  robots: { index: false, follow: false },
  applicationName: "ShortForge",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
