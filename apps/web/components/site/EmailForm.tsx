"use client";

import { CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import { joinCredits, joinUpdates, joinWaitlist } from "@/app/(site)/join-list";
import type { EmailList } from "@/lib/email-lists";
import { announceJoined } from "@/lib/list-joined";

const LISTS = {
  waitlist: {
    join: joinWaitlist,
    button: "Join the waitlist",
    variant: "default",
    promise: "We’ll only email you about the launch.",
    joined: (email: string) => `You’re on the waitlist. We’ll email ${email}.`,
  },
  updates: {
    join: joinUpdates,
    button: "Get updates",
    variant: "outline",
    promise: "News about Composer, now and then.",
    joined: (email: string) => `You’re signed up. We’ll send updates to ${email}.`,
  },
  credits: {
    join: joinCredits,
    button: "Ask for more",
    variant: "outline",
    promise: "We’ll only email you about credits.",
    joined: (email: string) => `You’re on the list. We’ll email ${email}.`,
  },
} as const;

/** Its children are more questions, above the email address. */
export function EmailForm({ list, children }: { list: EmailList; children?: ReactNode }) {
  const { join, button, variant, promise, joined } = LISTS[list];
  const [state, action, isPending] = useActionState(join, { status: "idle" });
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.status === "error") inputRef.current?.focus();
  }, [state]);

  if (state.status === "joined") return <Joined list={list}>{joined(state.email)}</Joined>;

  const error = state.status === "error" ? state.message : undefined;
  return (
    <form action={action} className="flex w-full max-w-lg flex-col gap-2">
      {children}
      <label htmlFor={id} className="text-sm font-medium">
        Email
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          ref={inputRef}
          id={id}
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          size="xl"
          className="min-w-56 flex-1"
          // The form clears itself after each try. Put back what they typed.
          key={state.status === "error" ? state.email : undefined}
          defaultValue={state.status === "error" ? state.email : undefined}
          aria-invalid={error !== undefined}
          aria-describedby={`${id}-note`}
        />
        <Button type="submit" variant={variant} size="xl" disabled={isPending} focusableWhenDisabled>
          {/* Both take up room, so the button keeps its width. */}
          <span className="grid *:col-start-1 *:row-start-1 *:transition-opacity *:duration-150">
            <span className={isPending ? "invisible opacity-0" : undefined}>{button}</span>
            <span className={isPending ? undefined : "invisible opacity-0"}>Joining…</span>
          </span>
        </Button>
      </div>
      {/* People never see this field. Programs that fill in every field do. A name such as
          "website" would let a browser's autofill put something in. */}
      <div hidden>
        <label htmlFor={`${id}-leave-empty`}>Leave this empty</label>
        {/* eslint-disable-next-line no-restricted-syntax -- nobody sees it */}
        <input id={`${id}-leave-empty`} name="leave-empty" tabIndex={-1} autoComplete="off" />
      </div>
      <p
        id={`${id}-note`}
        role={error ? "alert" : undefined}
        className={error ? "text-sm text-danger" : "text-sm text-muted-foreground"}
      >
        {error ?? (
          <>
            {promise} You must be 18 or older.{" "}
            <Link href="/privacy" className="underline underline-offset-4">
              Privacy
            </Link>
          </>
        )}
      </p>
    </form>
  );
}

/** Takes the form's place. The toast is what people notice, and this is still there after it. */
function Joined({ list, children }: { list: EmailList; children: string }) {
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // The button that had the focus is gone.
    messageRef.current?.focus({ preventScroll: true });
    announceJoined(list);
  }, [list]);

  return (
    <p
      ref={messageRef}
      tabIndex={-1}
      className="flex min-h-12 w-full max-w-lg items-center gap-3 text-lg outline-none transition-[opacity,translate] duration-200 starting:translate-y-1 starting:opacity-0"
    >
      <CircleCheckIcon aria-hidden className="size-6 shrink-0 text-success" />
      <span className="min-w-0 wrap-break-word">{children}</span>
    </p>
  );
}
