"use client";

import { CircleCheckIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useId, useRef } from "react";
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import { toast } from "@composer/ui/components/toast";
import { joinWaitlist } from "@/app/(site)/join-waitlist";

export function WaitlistForm() {
  const [state, action, isPending] = useActionState(joinWaitlist, { status: "idle" });
  const id = useId();

  if (state.status === "joined") return <Joined email={state.email} />;

  const error = state.status === "error" ? state.message : undefined;
  return (
    <form action={action} className="flex w-full max-w-lg flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Email
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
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
        <Button type="submit" size="xl" disabled={isPending} focusableWhenDisabled>
          {isPending ? "Joining…" : "Join the waitlist"}
        </Button>
      </div>
      {/* People never see this field. Programs that fill in every field do. A name such as
          "website" would let a browser's autofill put something in. */}
      <div hidden>
        <label htmlFor={`${id}-leave-empty`}>Leave this empty</label>
        <input id={`${id}-leave-empty`} name="leave-empty" tabIndex={-1} autoComplete="off" />
      </div>
      <p
        id={`${id}-note`}
        role={error ? "alert" : undefined}
        className={error ? "text-sm text-(--color-warning-text)" : "text-sm text-muted-foreground"}
      >
        {error ?? (
          <>
            Only news about Composer’s launch. You have to be 18 or older.{" "}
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
function Joined({ email }: { email: string }) {
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // The button that had the focus is gone.
    messageRef.current?.focus({ preventScroll: true });
    toast.success("You’re on the waitlist", {
      id: "waitlist",
      description: "We’ll email you when you can try Composer.",
      duration: 8000,
    });
  }, []);

  return (
    <p
      ref={messageRef}
      tabIndex={-1}
      className="flex min-h-12 w-full max-w-lg items-center gap-3 text-lg outline-none"
    >
      <CircleCheckIcon aria-hidden className="size-6 shrink-0 text-success" />
      <span className="min-w-0 wrap-break-word">
        You’re on the waitlist. We’ll email {email}.
      </span>
    </p>
  );
}
