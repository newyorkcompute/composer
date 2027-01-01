import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Skeleton } from "@composer/ui/components/skeleton";

import { AccountHeading, AccountMain, AccountPage } from "@/components/AccountPage";
import { Loading } from "@/components/Page";
import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { personClient } from "@/lib/supabase/clients";

import { OpenComposer } from "./open-composer";

export const metadata: Metadata = { title: "Sign in to the app", robots: { index: false } };

/** Where Supabase sends people who press "Sign in" in the desktop app. */
export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <AccountPage>
      <AccountMain>
        <AccountHeading title="Sign in to the Composer app" />
        <Loading shapes={<ConsentShapes />}>
          <Consent searchParams={searchParams} />
        </Loading>
      </AccountMain>
    </AccountPage>
  );
}

async function Consent({ searchParams }: Pick<PageProps<"/oauth/consent">, "searchParams">) {
  const id = (await searchParams).authorization_id;
  if (typeof id !== "string") return <StartAgain />;

  const account = await currentAccount();
  if (!account) redirect(signInPath(`/oauth/consent?authorization_id=${encodeURIComponent(id)}`));

  const { data } = await (await personClient()).auth.oauth.getAuthorizationDetails(id);
  if (!data) return <StartAgain />;
  // Someone who signed in to the app before isn't asked again.
  return (
    <OpenComposer
      email={account.email}
      authorizationId={id}
      link={"redirect_url" in data ? data.redirect_url : undefined}
    />
  );
}

/** Two or three lines and a button. */
function ConsentShapes() {
  return (
    <div role="status" aria-label="Loading your account" className="flex flex-col">
      <Skeleton className="my-1 h-4 w-full" />
      <Skeleton className="my-1 h-4 w-full" />
      <Skeleton className="my-1 h-4 w-2/5" />
      <Skeleton className="mt-4 h-11 w-full rounded-full pointer-fine:h-9" />
    </div>
  );
}

function StartAgain() {
  return (
    <p className="text-muted-foreground">
      This sign-in has run out. Go back to Composer and press Sign in again.
    </p>
  );
}
