import Link from "next/link";
import { ComposerLogo } from "@composer/ui/composer-logo";

/** Composer's logo and name, in the top left corner of every page. */
export function HomeLink() {
  return (
    <Link
      href="/"
      className="flex min-h-11 items-center gap-2.5 text-lg font-semibold tracking-tight transition-[scale] duration-150 active:scale-[0.96]"
    >
      <ComposerLogo className="size-7" />
      Composer
    </Link>
  );
}
