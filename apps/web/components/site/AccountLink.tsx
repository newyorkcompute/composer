"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense, use, useState, useSyncExternalStore, type ReactNode } from "react";

import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";

import type { AccountAnswer } from "@/app/api/account/route";

/** Supabase's session cookie, or its first part if it is long. Most visitors have none, so we don't ask. */
const sessionCookie = () => /(?:^|; )(sb-[^=;]+-auth-token(?:\.\d+)?=[^;]*)/.exec(document.cookie)?.[1] ?? null;
/** Nothing tells us about a new cookie, but React reads it again each time the header comes back into view. */
const subscribe = () => () => {};

/** Undefined if the server can't say. The plain icon then stays, and still opens the account. */
async function loadAccount(): Promise<AccountAnswer | undefined> {
  const response = await fetch("/api/account").catch(() => null);
  return response?.ok ? ((await response.json()) as AccountAnswer) : undefined;
}

/**
 * "Sign in", or the picture of whoever is signed in, which opens their account. The picture is the
 * last thing in the header. "Sign in" leaves that place to the button passed in, which matters more.
 */
export function AccountLink({ children: button }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribe, sessionCookie, () => null);
  // Next.js keeps the header while people sign in or out on another page, so a new session asks again.
  return session ? <LoadedAccountLink key={session} button={button} /> : <SignedOut button={button} />;
}

function LoadedAccountLink({ button }: { button: ReactNode }) {
  const [answer] = useState(loadAccount);
  return (
    <Suspense fallback={<SignedIn button={button} />}>
      <AnsweredAccountLink answer={answer} button={button} />
    </Suspense>
  );
}

function AnsweredAccountLink({
  answer,
  button,
}: {
  answer: ReturnType<typeof loadAccount>;
  button: ReactNode;
}) {
  const account = use(answer);
  return account === null ? <SignedOut button={button} /> : <SignedIn account={account} button={button} />;
}

function SignedOut({ button }: { button: ReactNode }) {
  return (
    <>
      <Button
        variant="ghost"
        size="xl"
        className="px-3.5 pointer-fine:h-8 max-sm:px-2"
        render={<Link href="/sign-in" />}
      >
        Sign in
      </Button>
      {button}
    </>
  );
}

function SignedIn({ account, button }: { account?: AccountAnswer; button: ReactNode }) {
  return (
    <>
      {button}
      <PictureLink account={account} />
    </>
  );
}

function PictureLink({ account }: { account?: AccountAnswer }) {
  return (
    <Link
      href="/account"
      aria-label="Your account"
      // The picture is smaller than the area to press. This puts its edge at the page's.
      className="flex size-11 shrink-0 items-center justify-center rounded-full sm:-me-1.5 transition-[scale,opacity] duration-150 hover:opacity-85 active:scale-[0.96]"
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
