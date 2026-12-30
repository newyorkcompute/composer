import type { Metadata } from "next";

import { AccountHeading, AccountPage } from "@/components/AccountPage";
import { PrimaryLink } from "@/components/form-controls";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <AccountPage>
      <AccountHeading title="Page not found">
        The link may be old, or the address has a typo.
      </AccountHeading>
      <div className="flex justify-center">
        <PrimaryLink href="/">Go to the home page</PrimaryLink>
      </div>
    </AccountPage>
  );
}
