import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { AccountLink } from "@/components/site/AccountLink";
import { HeaderDownloadButton } from "@/components/site/HeaderDownloadButton";
import { HomeLink } from "@/components/site/HomeLink";
import { LinkSiteLogo } from "@/components/songs/LinkSiteLogo";
import { downloadForNewUsers } from "@/lib/mac-download";
import { REPOSITORY_URL } from "@/lib/repository";
import { COMPOSER_ON_X } from "@/lib/site";

export async function SiteHeader() {
  const isOpen = (await downloadForNewUsers()) !== null;
  return (
    <header className="site-header site-width sticky top-0 z-10 flex h-(--header-height) items-center justify-between gap-3">
      <HomeLink />
      <nav aria-label="Main" className="flex items-center gap-1 max-sm:-me-2 max-sm:gap-0">
        <Button variant="ghost" size="xl" className="px-3.5 pointer-fine:h-8 max-sm:px-2" render={<Link href="/pricing" />}>
          Pricing
        </Button>
        {/* A plain link: GitHub's own star button would load its scripts and tell it about every visit. */}
        <Button
          variant="ghost"
          size="xl"
          className="w-11 px-0 pointer-fine:h-8 pointer-fine:w-10"
          render={<a href={REPOSITORY_URL} aria-label="Star Composer on GitHub" />}
        >
          <GitHubMark />
        </Button>
        {/* The narrowest phones have no room for it. The footer has the same link. */}
        <Button
          variant="ghost"
          size="xl"
          className="w-11 px-0 pointer-fine:h-8 pointer-fine:w-10 max-[375px]:hidden"
          render={<a href={COMPOSER_ON_X} aria-label="Follow Composer on X" />}
        >
          <LinkSiteLogo site="x" className="size-4" />
        </Button>
        <AccountLink>
          {/* On a phone there is no room for it, and the home page starts with the same thing. */}
          {isOpen ? (
            <HeaderDownloadButton className="px-3.5 pointer-fine:h-8 max-sm:hidden" />
          ) : (
            <Button
              variant="outline"
              size="xl"
              className="px-3.5 pointer-fine:h-8 max-sm:hidden"
              render={<Link href="/#waitlist" />}
            >
              Join the waitlist
            </Button>
          )}
        </AccountLink>
      </nav>
    </header>
  );
}

function GitHubMark() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="currentColor" className="size-4.5">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}
