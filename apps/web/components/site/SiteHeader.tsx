import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { ComposerLogo } from "@composer/ui/composer-logo";

export function SiteHeader() {
  return (
    <header className="site-width sticky top-0 z-10 flex h-(--header-height) items-center justify-between gap-3 bg-background">
      <Link
        href="/"
        className="flex min-h-11 items-center gap-2.5 text-lg font-semibold tracking-tight"
      >
        <ComposerLogo className="size-7" />
        Composer
      </Link>
      <nav aria-label="Main" className="flex items-center gap-1">
        <Button variant="ghost" size="xl" className="h-11 px-4" render={<Link href="/pricing" />}>
          Pricing
        </Button>
        {/* On a phone there is no room for it, and the form is right below. */}
        <Button
          variant="outline"
          size="xl"
          className="h-11 px-4 max-sm:hidden"
          render={<Link href="/#waitlist" />}
        >
          Join the waitlist
        </Button>
      </nav>
    </header>
  );
}
