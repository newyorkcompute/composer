"use client";

import { useActionState, useState } from "react";

import { FormButton, Problem, TextField } from "@/components/form-controls";

import { finishSignIn, startSignIn, type SignInState } from "./actions";

export function SignInHeader() {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">Sign in to Composer</h1>
      <p className="text-muted-foreground">New here? This makes your account too.</p>
    </header>
  );
}

export function SignInForm({ next, googleFailed }: { next: string; googleFailed: boolean }) {
  // Asking for a new code starts over, which clears both forms.
  const [attempt, setAttempt] = useState(0);
  return (
    <SignInSteps
      key={attempt}
      next={next}
      googleFailed={googleFailed && attempt === 0}
      onStartOver={() => setAttempt(attempt + 1)}
    />
  );
}

function SignInSteps({
  next,
  googleFailed,
  onStartOver,
}: {
  next: string;
  googleFailed: boolean;
  onStartOver: () => void;
}) {
  const [start, startAction, starting] = useActionState<SignInState, FormData>(
    startSignIn,
    googleFailed
      ? { problem: { field: "form", message: "Google didn't sign you in. Try again, or use your email." } }
      : {},
  );
  const problemWith = (field: string) =>
    start.problem?.field === field ? start.problem.message : undefined;

  if (start.sentTo) return <CodeStep email={start.sentTo} next={next} onStartOver={onStartOver} />;

  return (
    <>
      <SignInHeader />
      <form action={startAction} className="flex flex-col gap-5" noValidate>
        {/* Pressing Return uses a form's first button, and that shouldn't be Google. */}
        <button type="submit" name="method" value="email" hidden />
        <input type="hidden" name="next" value={next} />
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
      </form>
    </>
  );
}

function CodeStep({
  email,
  next,
  onStartOver,
}: {
  email: string;
  next: string;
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
        <input type="hidden" name="next" value={next} />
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
