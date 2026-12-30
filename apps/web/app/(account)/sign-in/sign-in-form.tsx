"use client";

import { ChatGptButton } from "@composer/ui/components/chatgpt-button";
import { GoogleButton } from "@composer/ui/components/google-button";
import googleLogo from "@composer/ui/google-logo.svg";
import { Mail } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useState } from "react";

import { AccountHeading } from "@/components/AccountPage";
import { FormButton, Problem, TextField } from "@/components/form-controls";

import { finishSignIn, startSignIn, type SignInState } from "./actions";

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

/** Why Google or ChatGPT sent someone back without signing them in. */
function ReturnProblem({ canEmail }: { canEmail: boolean }) {
  const address = useSearchParams();
  const name = address.get("with") === "chatgpt" ? "ChatGPT" : "Google";
  const failed = address.get("failed");
  if (!failed) return null;
  if (failed === "closed") {
    return (
      <Problem id="return-problem">
        {`That ${name} account has no Composer account, and we aren't taking new ones right now.`}
      </Problem>
    );
  }
  if (failed === "unverified") {
    return (
      <Problem id="return-problem">
        {`${name} hasn't confirmed your email address yet. Confirm it there, then try again.`}
      </Problem>
    );
  }
  return (
    <Problem id="return-problem">
      {`${name} didn't sign you in. Try again${canEmail ? ", or use your email" : ""}.`}
    </Problem>
  );
}

/** Codes by email need a mail server, so they only show where one is set up. */
export function SignInForm({
  canEmail,
  canChatGpt,
  isOpen,
}: {
  canEmail: boolean;
  canChatGpt: boolean;
  isOpen: boolean;
}) {
  // Asking for a new code starts over, which clears both forms.
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      canEmail={canEmail}
      canChatGpt={canChatGpt}
      isOpen={isOpen}
      isFirstAttempt={attempt === 0}
      onStartOver={() => setAttempt(attempt + 1)}
    />
  );
}

function SignInSteps({
  canEmail,
  canChatGpt,
  isOpen,
  isFirstAttempt,
  onStartOver,
}: {
  canEmail: boolean;
  canChatGpt: boolean;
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
        {canEmail ? (
          // eslint-disable-next-line no-restricted-syntax -- nobody sees it
          <button type="submit" name="method" value="email" hidden />
        ) : null}
        <NextField />
        <div className="flex flex-col items-center gap-1 text-center">
          <label className="flex min-h-11 items-center gap-3">
            {/* eslint-disable-next-line no-restricted-syntax -- a checkbox works before the page's code loads */}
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
        <GoogleButton
          type="submit"
          name="method"
          value="google"
          size="xl"
          logo={googleLogo.src}
          disabled={starting}
        />
        {canChatGpt ? (
          <ChatGptButton type="submit" name="method" value="chatgpt" size="xl" disabled={starting} />
        ) : null}
        {canEmail ? (
          <>
            <p className="flex items-center gap-4 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
              or
            </p>
            <TextField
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
            <ReturnProblem canEmail={canEmail} />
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
