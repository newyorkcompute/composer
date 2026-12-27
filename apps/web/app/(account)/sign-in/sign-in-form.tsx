"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useActionState, useState } from "react";

import { FormButton, Problem, TextField } from "@/components/form-controls";

import { finishSignIn, startSignIn, type SignInState } from "./actions";

function SignInHeader() {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">Sign in to Composer</h1>
      <p className="text-muted-foreground">New here? This makes your account too.</p>
    </header>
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

function GoogleProblem() {
  if (useSearchParams().get("failed") !== "google") return null;
  return (
    <Problem id="google-problem">
      Google didn&apos;t sign you in. Try again, or use your email.
    </Problem>
  );
}

export function SignInForm() {
  // Asking for a new code starts over, which clears both forms.
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      isFirstAttempt={attempt === 0}
      onStartOver={() => setAttempt(attempt + 1)}
    />
  );
}

function SignInSteps({
  isFirstAttempt,
  onStartOver,
}: {
  isFirstAttempt: boolean;
  onStartOver: () => void;
}) {
  const [start, startAction, starting] = useActionState<SignInState, FormData>(startSignIn, {});
  const problemWith = (field: string) =>
    start.problem?.field === field ? start.problem.message : undefined;

  if (start.sentTo) return <CodeStep email={start.sentTo} onStartOver={onStartOver} />;

  return (
    <>
      <SignInHeader />
      <form action={startAction} className="flex flex-col gap-5" noValidate>
        {/* Pressing Return uses a form's first button, and that shouldn't be Google. */}
        <button type="submit" name="method" value="email" hidden />
        <NextField />
        <div className="flex flex-col gap-1">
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
        <FormButton primary name="method" value="google" disabled={starting}>
          Continue with Google
        </FormButton>
        <p className="text-center text-sm text-muted-foreground">or</p>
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
          Email me a code
        </FormButton>
        <Problem id="form-problem">{problemWith("form")}</Problem>
        {isFirstAttempt && !start.problem ? (
          <Suspense fallback={null}>
            <GoogleProblem />
          </Suspense>
        ) : null}
      </form>
      <p className="text-sm text-muted-foreground">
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
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Check your email</h1>
        <p className="text-muted-foreground">We sent a code to {email}. It works for ten minutes.</p>
      </header>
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
