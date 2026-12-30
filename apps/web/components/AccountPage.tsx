import type { ReactNode } from "react";

import { HomeLink } from "@/components/site/HomeLink";

/** The logo, and one narrow column for everything about an account. */
export function AccountPage({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="site-width flex h-(--header-height) items-center">
        <HomeLink />
      </header>
      <main className="mx-auto flex w-full max-w-md flex-col gap-8 px-5 pt-8 pb-16 sm:pt-20">
        {children}
      </main>
    </>
  );
}
