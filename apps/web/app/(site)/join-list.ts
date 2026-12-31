"use server";

import { count } from "@/lib/analytics";
import { isBot } from "@/lib/bot-check";
import { parseComputer } from "@/lib/computers";
import { addToList, addToUpdates, parseEmail, type EmailList } from "@/lib/email-lists";

export type JoinState =
  | { status: "idle" }
  | { status: "joined"; email: string }
  | { status: "error"; message: string; email: string };

export async function joinWaitlist(_: JoinState, form: FormData): Promise<JoinState> {
  return join("waitlist", form);
}

export async function joinUpdates(_: JoinState, form: FormData): Promise<JoinState> {
  const computer = parseComputer(form.get("computer"));
  return join("updates", form, (email) => addToUpdates(email, computer));
}

export async function joinCredits(_: JoinState, form: FormData): Promise<JoinState> {
  return join("credits", form);
}

async function join(
  list: EmailList,
  form: FormData,
  save = (email: string) => addToList(list, email),
): Promise<JoinState> {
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
    await save(email);
  } catch (error) {
    console.error(error);
    return {
      status: "error",
      message: "We couldn’t add you just now. Please try again in a few minutes.",
      email: typed,
    };
  }
  await count(`${list} joined`);
  // The same answer for a new address and a known one, so nobody can check who has signed up.
  return { status: "joined", email };
}
