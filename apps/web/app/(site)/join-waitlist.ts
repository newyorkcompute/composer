"use server";

import { count } from "@/lib/analytics";
import { isBot } from "@/lib/bot-check";
import { addToWaitlist, parseEmail } from "@/lib/waitlist";

type WaitlistState =
  | { status: "idle" }
  | { status: "joined"; email: string }
  | { status: "error"; message: string; email: string };

export async function joinWaitlist(_: WaitlistState, form: FormData): Promise<WaitlistState> {
  const typed = String(form.get("email") ?? "");
  // Only a program fills in the hidden field. It gets the same answer as everyone else.
  if (form.get("leave-empty")) return { status: "joined", email: typed };

  const email = parseEmail(typed);
  if (!email) {
    return {
      status: "error",
      message: "Check your email address. It should look like you@example.com.",
      email: typed,
    };
  }
  if (await isBot()) {
    return {
      status: "error",
      message: "We couldn’t tell that you’re a person. Reload the page and try again.",
      email: typed,
    };
  }
  try {
    await addToWaitlist(email);
  } catch (error) {
    console.error(error);
    return {
      status: "error",
      message: "We couldn’t add you just now. Please try again in a few minutes.",
      email: typed,
    };
  }
  await count("waitlist joined");
  // The same answer for a new address and a known one, so nobody can check who has signed up.
  return { status: "joined", email };
}
