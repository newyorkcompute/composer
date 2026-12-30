import Link from "next/link";
import { Toaster } from "@composer/ui/components/toast";
import { SiteHeader } from "@/components/site/SiteHeader";
import { REPOSITORY_URL } from "@/lib/repository";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <a href="#content" className="skip-link">
        Skip to content
      </a>
      <SiteHeader />
      {children}
      <footer className="site-width mt-16 flex flex-wrap items-center gap-x-6 py-8 text-sm text-muted-foreground">
        <p className="me-auto py-3">© 2026 New York Compute</p>
        <div className="flex gap-x-6">
          <Link href="/pricing" className="py-3 hover:text-foreground">
            Pricing
          </Link>
          <Link href="/privacy" className="py-3 hover:text-foreground">
            Privacy
          </Link>
          {/* A plain link: GitHub's own star button would load its scripts and tell it about every visit. */}
          <a href={REPOSITORY_URL} className="py-3 hover:text-foreground">
            GitHub
          </a>
        </div>
      </footer>
      <Toaster />
    </>
  );
}
