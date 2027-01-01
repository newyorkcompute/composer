"use client";

import { UserRound } from "lucide-react";
import Link from "next/link";
import { Suspense, use, useState, useSyncExternalStore, type ReactNode } from "react";

import { Button } from "@composer/ui/components/button";

import type { AccountAnswer } from "@/app/api/account/route";

import { AccountMenu } from "./AccountMenu";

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
 * "Sign in", or the picture of whoever is signed in, which opens a menu. The picture is the
 * last thing in the header. "Sign in" leaves that place to the button passed in, which matters more.
 */
export function AccountLink({ children: button }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribe, sessionCookie, () => null);
  // Next.js keeps the header while people sign in or out on another page, so a new session asks again.
  if (session) return <LoadedAccountLink key={session} button={button} />;
  return (
    <>
      <SignInLink />
      {button}
    </>
  );
}

/** The button stays in place when the answer comes, so that it keeps the focus. */
function LoadedAccountLink({ button }: { button: ReactNode }) {
  const [answer] = useState(loadAccount);
  return (
    <>
      <Suspense>
        <SignInLinkIfSignedOut answer={answer} />
      </Suspense>
      {button}
      <Suspense fallback={<PictureLink />}>
        <PictureIfSignedIn answer={answer} />
      </Suspense>
    </>
  );
}

type Answer = ReturnType<typeof loadAccount>;

function SignInLinkIfSignedOut({ answer }: { answer: Answer }) {
  return use(answer) === null && <SignInLink />;
}

function PictureIfSignedIn({ answer }: { answer: Answer }) {
  const account = use(answer);
  if (account === null) return null;
  return account ? <AccountMenu account={account} className={PICTURE_CLASSES} /> : <PictureLink />;
}

function SignInLink() {
  return (
    <Button variant="ghost" size="xl" className="px-3.5 pointer-fine:h-8 max-sm:px-2" render={<Link href="/sign-in" />}>
      Sign in
    </Button>
  );
}

/** The picture is smaller than the area to press. The margin puts its edge at the page's. */
const PICTURE_CLASSES =
  "flex size-11 shrink-0 items-center justify-center rounded-full sm:-me-1.5 transition-[scale,opacity] duration-150 hover:opacity-85 active:scale-[0.96]";

/** Until we know who is signed in. */
function PictureLink() {
  return (
    <Link href="/account" aria-label="Your account" className={PICTURE_CLASSES}>
      <span className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <UserRound aria-hidden className="size-4" />
      </span>
    </Link>
  );
}
