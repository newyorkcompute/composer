import Link from "next/link";
import { JoinedToast } from "@/components/site/JoinedToast";
import { SiteHeader } from "@/components/site/SiteHeader";
import { allPosts } from "@/lib/posts";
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
          {allPosts().length > 0 && (
            <Link href="/blog" className="py-3 transition-colors hover:text-foreground">
              Blog
            </Link>
          )}
          <Link href="/pricing" className="py-3 transition-colors hover:text-foreground">
            Pricing
          </Link>
          <Link href="/privacy" className="py-3 transition-colors hover:text-foreground">
            Privacy
          </Link>
          <a href={REPOSITORY_URL} className="py-3 transition-colors hover:text-foreground">
            GitHub
          </a>
        </div>
      </footer>
      <JoinedToast />
    </>
  );
}
