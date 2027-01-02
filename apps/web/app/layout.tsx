import type { Metadata } from "next";
import type { CSSProperties } from "react";
import localFont from "next/font/local";
import { Suspense } from "react";
import { CountVisits } from "@/components/CountVisits";
import { PlayerProvider } from "@/components/songs/Player";
import { VercelAnalytics } from "@/components/VercelAnalytics";
import { SITE_URL, X_PREVIEW } from "@/lib/site";
import "./globals.css";

/** Next.js preloads it, and gives the font shown until then the same width, so no text jumps. */
const geist = localFont({
  src: "../../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
  weight: "100 900",
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Each page's own address, without what follows a "?".
  alternates: { canonical: "./" },
  title: { default: "Composer: the AI-native DAW for Mac", template: "%s · Composer" },
  description: "Composer is the AI-native DAW for Mac. Start with an idea, a sample or a melody, and take it all the way to a finished song.",
  // No title or description here, so a shared link shows those of its page. The picture is opengraph-image.png.
  openGraph: { type: "website" },
  twitter: X_PREVIEW,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // Takes the place of the font name in theme.css.
    <html lang="en" style={{ "--font-family-sans": geist.style.fontFamily } as CSSProperties}>
      <body>
        <PlayerProvider>{children}</PlayerProvider>
        {process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && (
          // The address of a song's or a person's page isn't known when the site is built.
          <Suspense>
            <CountVisits />
          </Suspense>
        )}
        {/* Its script only exists on Vercel, and previews would cost the same as real visits. */}
        {process.env.VERCEL_ENV === "production" && <VercelAnalytics />}
      </body>
    </html>
  );
}
