import "server-only";
import { z } from "zod";

export const spendingAlertSchema = z.object({
  period: z.enum(["day", "month"]),
  percent: z.number(),
  spentUsd: z.number(),
  capUsd: z.number(),
});

export type SpendingAlert = z.infer<typeof spendingAlertSchema>;

// Resend sends from this address for accounts that have no domain yet, but only to their owner.
const DEFAULT_SENDER = "Composer <onboarding@resend.dev>";

function describe({ period, percent, spentUsd, capUsd }: SpendingAlert) {
  const spent = `$${spentUsd.toFixed(2)} of $${capUsd}`;
  const when = period === "day" ? "today" : "this month";
  return percent >= 100
    ? `AI is paused: Composer has spent ${spent} ${when}`
    : `Composer has spent ${percent}% of its AI budget ${when} (${spent})`;
}

async function sendSpendingAlert(alert: SpendingAlert) {
  const subject = describe(alert);
  console.warn(subject);
  const { RESEND_API_KEY, SPENDING_ALERTS_TO, SPENDING_ALERTS_FROM } = process.env;
  if (!RESEND_API_KEY || !SPENDING_ALERTS_TO) return;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: SPENDING_ALERTS_FROM || DEFAULT_SENDER,
        to: SPENDING_ALERTS_TO,
        subject,
        text: `${subject}.\n\nThe limits are in the ai_limits table. At 100%, new AI requests stop until the ${alert.period} is over or you raise the limit.`,
      }),
    });
    if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  } catch (error) {
    console.error("A spending alert could not be sent:", error);
  }
}

/**
 * Emails whoever runs Composer when spending passes a mark. The database names each mark
 * only once. It never throws: a lost email must not fail the request that crossed the mark.
 */
export async function sendSpendingAlerts(alerts: readonly SpendingAlert[]) {
  await Promise.all(alerts.map(sendSpendingAlert));
}
