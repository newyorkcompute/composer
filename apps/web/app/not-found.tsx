import type { Metadata } from "next";

import { AccountPage } from "@/components/AccountPage";
import { PageNotFound } from "@/components/PageNotFound";

export const metadata: Metadata = { title: "Page not found" };

/** For addresses that no layout covers, so it brings its own logo. */
export default function NotFound() {
  return (
    <AccountPage>
      <PageNotFound />
    </AccountPage>
  );
}
