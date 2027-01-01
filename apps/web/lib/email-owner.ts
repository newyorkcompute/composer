import "server-only";

// Resend sends from this address for accounts that have no domain yet, but only to their owner.
const DEFAULT_SENDER = "Composer <onboarding@resend.dev>";

/** Emails whoever runs Composer. It never throws: a lost email must not fail what it is about. */
export async function emailOwner(subject: string, text: string) {
  console.warn(subject);
  const { RESEND_API_KEY, SPENDING_ALERTS_TO, SPENDING_ALERTS_FROM } = process.env;
  if (!RESEND_API_KEY || !SPENDING_ALERTS_TO) return;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: SPENDING_ALERTS_FROM || DEFAULT_SENDER, to: SPENDING_ALERTS_TO, subject, text }),
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  } catch (error) {
    console.error("An email to the owner could not be sent:", error);
  }
}
