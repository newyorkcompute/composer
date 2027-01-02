import { AccountHeading, AccountMain } from "@/components/AccountPage";
import { PrimaryLink } from "@/components/form-controls";

/** Goes inside a layout that already has the logo. */
export function PageNotFound() {
  return (
    <AccountMain>
      <AccountHeading title="Page not found">The link may be old, or the address has a typo.</AccountHeading>
      <div className="flex justify-center">
        <PrimaryLink href="/">Go to the home page</PrimaryLink>
      </div>
    </AccountMain>
  );
}
