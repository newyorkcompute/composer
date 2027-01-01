import type { Metadata } from "next";

import { AccountHeading, AccountMain } from "@/components/AccountPage";
import { PrimaryLink } from "@/components/form-controls";

export const metadata: Metadata = { title: "Account deleted", robots: { index: false } };

export default function AccountDeletedPage() {
  return (
    <AccountMain>
      <AccountHeading title="Your account is deleted">
        If you had a plan, it has ended and you won’t be charged again. The projects on your Mac are still there.
      </AccountHeading>
      <PrimaryLink href="/">Go to the homepage</PrimaryLink>
    </AccountMain>
  );
}
