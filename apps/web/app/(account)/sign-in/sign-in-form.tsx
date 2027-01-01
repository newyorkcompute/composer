"use client";

import { GoogleButton } from "@composer/ui/components/google-button";
import googleLogo from "@composer/ui/google-logo.svg";
import { Mail } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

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

function ContinueWithGoogle() {
  const { pending, data } = useFormStatus();
  return (
    <GoogleButton
      type="submit"
      name="method"
      value="google"
      size="xl"
      className="mx-auto h-12 w-full max-w-80 text-base pointer-fine:h-11"
      logo={googleLogo.src}
      isOpening={data?.get("method") === "google"}
      disabled={pending}
    />
  );
}

/** Codes by email need a mail server, so they only show where one is set up. */
export function SignInForm({ canEmail, offer }: { canEmail: boolean; offer: string | null }) {
  // Asking for a new code starts over, which clears both forms.
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      canEmail={canEmail}
      offer={offer}
      isFirstAttempt={attempt === 0}
      onStartOver={() => setAttempt(attempt + 1)}
    />
  );
}

function SignInSteps({
  canEmail,
  offer,
  isFirstAttempt,
  onStartOver,
}: {
  canEmail: boolean;
  /** What new people get, or null while they can't make an account. */
  offer: string | null;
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
        {offer ?? (
          <>
            New here? We aren&apos;t taking new accounts right now.{" "}
            <Link href="/#waitlist" className="underline underline-offset-4">
              Join the waitlist
            </Link>
            .
          </>
        )}
      </AccountHeading>
      <form action={startAction} className="flex flex-col gap-4" noValidate>
        {/* Pressing Return uses a form's first button, and that shouldn't be Google. */}
        {canEmail ? (
          // eslint-disable-next-line no-restricted-syntax -- nobody sees it
          <button type="submit" name="method" value="email" hidden />
        ) : null}
        <NextField />
        <ContinueWithGoogle />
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
        <div className="text-center text-balance empty:hidden">
          <Problem id="form-problem">{problemWith("form")}</Problem>
          {isFirstAttempt && !start.problem ? (
            <Suspense fallback={null}>
              <GoogleProblem canEmail={canEmail} />
            </Suspense>
          ) : null}
        </div>
        <p className="text-center text-sm text-balance text-muted-foreground">
          By continuing, you agree to the{" "}
          <Link href="/terms" className="underline underline-offset-4">
            Terms
          </Link>{" "}
          and confirm that you&apos;re 18 or older. <br className="max-sm:hidden" />
          See what we store in{" "}
          <Link href="/privacy" className="underline underline-offset-4">
            Privacy
          </Link>
          .
        </p>
      </form>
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
