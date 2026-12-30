"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense, use, useState, useSyncExternalStore } from "react";

import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";

import type { AccountAnswer } from "@/app/api/account/route";

/** Supabase's session cookie, which can come in numbered parts. Most visitors have none, so we don't ask. */
const hasSessionCookie = () => /(?:^|; )sb-[^=;]+-auth-token(?:\.\d+)?=/.test(document.cookie);
const neverChanges = () => () => {};

/** Undefined if the server can't say. The plain icon then stays, and still opens the account. */
async function loadAccount(): Promise<AccountAnswer | undefined> {
  const response = await fetch("/api/account").catch(() => null);
  return response?.ok ? ((await response.json()) as AccountAnswer) : undefined;
}

/** "Sign in", or the picture of whoever is signed in, which opens their account. */
export function AccountLink() {
  const mayBeSignedIn = useSyncExternalStore(neverChanges, hasSessionCookie, () => false);
  return mayBeSignedIn ? <LoadedAccountLink /> : <SignInLink />;
}

function LoadedAccountLink() {
  const [answer] = useState(loadAccount);
  return (
    <Suspense fallback={<PictureLink />}>
      <AnsweredAccountLink answer={answer} />
    </Suspense>
  );
}

function AnsweredAccountLink({ answer }: { answer: ReturnType<typeof loadAccount> }) {
  const account = use(answer);
  return account === null ? <SignInLink /> : <PictureLink account={account} />;
}

function SignInLink() {
  return (
    <Button variant="ghost" size="xl" className="h-11 px-4 max-sm:px-2" render={<Link href="/sign-in" />}>
      Sign in
    </Button>
  );
}

function PictureLink({ account }: { account?: AccountAnswer }) {
  return (
    <Link
      href="/account"
      aria-label="Your account"
      className="flex size-11 shrink-0 items-center justify-center rounded-full transition-[scale,opacity] duration-150 hover:opacity-85 active:scale-[0.96]"
    >
      {account ? (
        <Avatar name={account.email} picture={account.picture} />
      ) : (
        <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <UserRound aria-hidden className="size-4" />
        </span>
      )}
    </Link>
  );
}
