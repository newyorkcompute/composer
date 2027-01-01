import type { ReactNode } from "react";

import { HomeLink } from "@/components/site/HomeLink";

/** The logo, and one narrow column for everything about an account. */
export function AccountPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col overflow-x-clip">
      <header className="site-width flex h-(--header-height) shrink-0 items-center">
        <HomeLink />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-5 pt-8 pb-16 sm:pt-20">
        {children}
      </main>
    </div>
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
