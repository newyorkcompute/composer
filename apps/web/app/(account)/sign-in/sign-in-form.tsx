"use client";

import { Button } from "@composer/ui/components/button";
import { Mail } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useState } from "react";

import { AccountHeading } from "@/components/AccountPage";
import { FormButton, Problem, TextField } from "@/components/form-controls";

import { finishSignIn, startSignIn, type SignInState } from "./actions";
import googleLogo from "./google.svg";

/** Its colors, logo and words follow Google's rules for this button. */
function GoogleButton({ disabled }: { disabled: boolean }) {
  return (
    <Button
      type="submit"
      name="method"
      value="google"
      disabled={disabled}
      variant="ghost"
      size="xl"
      className="gap-2.5 border-(--color-google-edge) bg-(--color-google-fill) text-(--color-google-text) hover:bg-[color-mix(in_oklab,var(--color-google-fill),var(--color-google-text)_8%)] hover:text-(--color-google-text) dark:hover:bg-[color-mix(in_oklab,var(--color-google-fill),var(--color-google-text)_8%)]"
    >
      <Image src={googleLogo} alt="" unoptimized loading="eager" className="size-5" />
      Continue with Google
    </Button>
  );
}

/** Where to go afterwards. Only this waits for the address, so the page itself is the same for all. */
function NextField() {
  return (
    <Suspense fallback={null}>
      <NextFieldFromAddress />
    </Suspense>
  );
}

function NextFieldFromAddress() {
  return <input type="hidden" name="next" value={useSearchParams().get("next") ?? ""} />;
}

function GoogleProblem({ canEmail }: { canEmail: boolean }) {
  const failed = useSearchParams().get("failed");
  if (failed === "closed") {
    return (
      <Problem id="google-problem">
        That Google account has no Composer account, and we aren&apos;t taking new ones right now.
      </Problem>
    );
  }
  if (failed !== "google") return null;
  return (
    <Problem id="google-problem">
      Google didn&apos;t sign you in. Try again{canEmail ? ", or use your email" : ""}.
    </Problem>
  );
}

/** Codes by email need a mail server, so they only show where one is set up. */
export function SignInForm({ canEmail, isOpen }: { canEmail: boolean; isOpen: boolean }) {
  // Asking for a new code starts over, which clears both forms.
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      canEmail={canEmail}
      isOpen={isOpen}
      isFirstAttempt={attempt === 0}
      onStartOver={() => setAttempt(attempt + 1)}
    />
  );
}

function SignInSteps({
  canEmail,
  isOpen,
  isFirstAttempt,
  onStartOver,
}: {
  canEmail: boolean;
  /** Whether new people can make an account. */
  isOpen: boolean;
  isFirstAttempt: boolean;
  onStartOver: () => void;
}) {
  const [start, startAction, starting] = useActionState<SignInState, FormData>(startSignIn, {});
  const problemWith = (field: string) =>
    start.problem?.field === field ? start.problem.message : undefined;

  if (start.sentTo) return <CodeStep email={start.sentTo} onStartOver={onStartOver} />;

  return (
    <>
      <AccountHeading title="Sign in to Composer">
        {isOpen ? (
          "New here? This makes your account too."
        ) : (
          <>
            New here? We aren&apos;t taking new accounts right now.{" "}
            <Link href="/#waitlist" className="underline underline-offset-4">
              Join the waitlist
            </Link>
            .
          </>
        )}
      </AccountHeading>
      <form action={startAction} className="flex flex-col gap-5" noValidate>
        {/* Pressing Return uses a form's first button, and that shouldn't be Google. */}
        {canEmail ? <button type="submit" name="method" value="email" hidden /> : null}
        <NextField />
        <div className="flex flex-col items-center gap-1 text-center">
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="adult"
              defaultChecked={start.typed?.adult}
              aria-invalid={problemWith("adult") ? true : undefined}
              aria-describedby={problemWith("adult") ? "adult-problem" : undefined}
              className="size-5 accent-primary"
            />
            I&apos;m 18 or older
          </label>
          <Problem id="adult-problem">{problemWith("adult")}</Problem>
        </div>
        <GoogleButton disabled={starting} />
        {canEmail ? (
          <>
            <p className="flex items-center gap-4 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              or
            </p>
            <TextField
              id="email"
              name="email"
              type="email"
              label="Email"
              autoComplete="email"
              placeholder="you@example.com"
              defaultValue={start.typed?.email}
              problem={problemWith("email")}
            />
            <FormButton name="method" value="email" disabled={starting}>
              <Mail aria-hidden className="size-5" />
              Email me a code
            </FormButton>
          </>
        ) : null}
        <Problem id="form-problem">{problemWith("form")}</Problem>
        {isFirstAttempt && !start.problem ? (
          <Suspense fallback={null}>
            <GoogleProblem canEmail={canEmail} />
          </Suspense>
        ) : null}
      </form>
      <p className="text-center text-sm text-muted-foreground">
        What we store about you is in{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy
        </Link>
        .
      </p>
    </>
  );
}

function CodeStep({
  email,
  onStartOver,
}: {
  email: string;
  onStartOver: () => void;
}) {
  const [state, action, checking] = useActionState<SignInState, FormData>(finishSignIn, {});
  return (
    <>
      <AccountHeading title="Check your email">
        We sent a code to {email}. It works for ten minutes.
      </AccountHeading>
      <form action={action} className="flex flex-col gap-4" noValidate>
        <NextField />
        <input type="hidden" name="email" value={email} />
        <TextField
          id="code"
          name="code"
          label="Code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          problem={state.problem?.message}
        />
        <FormButton primary disabled={checking}>
          Sign in
        </FormButton>
        <FormButton type="button" onClick={onStartOver}>
          Send a new code or use another way
        </FormButton>
      </form>
    </>
  );
}
