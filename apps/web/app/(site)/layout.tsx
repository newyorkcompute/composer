import Link from "next/link";
import { SiteHeader } from "@/components/site/SiteHeader";
import { REPOSITORY_URL } from "@/lib/repository";

export default function SiteLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      {children}
      <footer className="site-width flex flex-wrap items-center gap-x-5 py-10 text-sm text-muted-foreground">
        <p className="me-auto py-3">© 2026 New York Compute</p>
        <div className="flex gap-x-5">
          <a
            href={REPOSITORY_URL}
            className="py-3 underline underline-offset-4 hover:text-foreground"
          >
            Source on GitHub
          </a>
          <Link href="/privacy" className="py-3 underline underline-offset-4 hover:text-foreground">
            Privacy
          </Link>
        </div>
      </footer>
    </>
  );
}
