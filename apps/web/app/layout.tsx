import type { Metadata } from "next";
import type { CSSProperties } from "react";
import localFont from "next/font/local";
import { CountVisits } from "@/components/CountVisits";
import "./globals.css";

/** Next.js preloads it, and gives the font shown until then the same width, so no text jumps. */
const geist = localFont({
  src: "../../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  weight: "100 900",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  title: { default: "Composer", template: "%s · Composer" },
  description: "A music editor with AI that writes parts and changes only the bars you pick.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Takes the place of the font name in theme.css.
    <html lang="en" style={{ "--font-family-sans": geist.style.fontFamily } as CSSProperties}>
      <body>
        {children}
        {process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && <CountVisits />}
      </body>
    </html>
  );
}
