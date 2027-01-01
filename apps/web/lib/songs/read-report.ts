import "server-only";
import { z } from "zod";

import { isBot, NOT_A_PERSON } from "../bot-check";
import { parseEmail } from "../email-lists";

export type ReportState = { status: "idle" | "sent" } | { status: "error"; message: string };

const detailsSchema = z.string().trim().max(2000);

/** Reads what someone sent from a report window, or says what is wrong with it. */
export async function readReport<Reason extends string>(
  form: FormData,
  reasons: Record<Reason, string>,
): Promise<{ reason: Reason; details: string; email: string | null } | { problem: string }> {
  const reason = form.get("reason");
  const details = detailsSchema.safeParse(form.get("details") ?? "");
  const isReason = (value: unknown): value is Reason => typeof value === "string" && Object.hasOwn(reasons, value);
  if (!isReason(reason) || !details.success) {
    return { problem: "Pick a reason, and keep the details under 2,000 characters." };
  }
  const typedEmail = String(form.get("email") ?? "");
  const email = parseEmail(typedEmail);
  if (typedEmail && !email) return { problem: "Check your email address. It should look like you@example.com." };
  if (await isBot()) return { problem: NOT_A_PERSON };
  return { reason, details: details.data, email };
}
