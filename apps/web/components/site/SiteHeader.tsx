import Link from "next/link";
import { Button } from "@composer/ui/components/button";
import { ComposerLogo } from "@composer/ui/composer-logo";

export function SiteHeader() {
  return (
    <header className="site-width flex min-h-18 items-center justify-between gap-3">
      <Link
        href="/"
        className="flex min-h-11 items-center gap-2.5 text-lg font-semibold tracking-tight"
      >
        <ComposerLogo className="size-8" />
        Composer
      </Link>
      <nav aria-label="Main" className="flex items-center gap-1 max-sm:-me-5">
        <Button variant="ghost" size="xl" render={<Link href="/#pricing" />}>
          Pricing
        </Button>
        {/* On a phone there is no room for it, and the form is right below. */}
        <Button
          variant="outline"
          size="xl"
          className="max-sm:hidden"
          render={<Link href="/#waitlist" />}
        >
          Join the waitlist
        </Button>
      </nav>
    </header>
  );
}
