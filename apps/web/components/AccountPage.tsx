import type { ReactNode } from "react";

import { Page, PageFade } from "@/components/Page";
import { HomeLink } from "@/components/site/HomeLink";

/** The logo above an `AccountMain`. */
export function AccountPage({ children }: { children: ReactNode }) {
  return (
    // React only runs one that has no element around it, so the one in `AccountMain` works just between account pages.
    <PageFade>
      <div className="flex min-h-svh flex-col overflow-x-clip">
        <header className="site-header site-width flex h-(--header-height) shrink-0 items-center">
          <HomeLink />
        </header>
        {children}
      </div>
    </PageFade>
  );
}

/** One narrow column for everything about an account. Each page has its own, so that they fade into each other. */
export function AccountMain({ children }: { children: ReactNode }) {
  return (
    <Page className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-5 pt-8 pb-16 sm:pt-20">{children}</Page>
  );
}

export function AccountHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3 text-center">
      <h1 className="text-3xl font-medium tracking-tight text-balance sm:text-4xl">{title}</h1>
      {children ? (
        <p className="text-balance break-words text-muted-foreground">{children}</p>
      ) : null}
    </header>
  );
}
