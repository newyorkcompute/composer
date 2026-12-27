import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {children}
      <footer className="site-width flex flex-wrap items-center justify-between gap-x-6 py-10 text-sm text-muted-foreground">
        © 2026 New York Compute
        <Link href="/privacy" className="py-3 underline underline-offset-4">
          Privacy
        </Link>
      </footer>
    </>
  );
}
