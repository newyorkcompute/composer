import type { Metadata } from "next";
import "@fontsource-variable/geist/index.css";
import "@composer/ui/theme.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Composer", template: "%s · Composer" },
  description: "A music editor with AI that writes parts and changes only the bars you pick.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
