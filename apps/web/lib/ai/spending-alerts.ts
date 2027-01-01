import "server-only";
import { z } from "zod";

import { emailOwner } from "../email-owner";

export const spendingAlertSchema = z.object({
  period: z.enum(["day", "month"]),
  percent: z.number(),
  spentUsd: z.number(),
  capUsd: z.number(),
});

export type SpendingAlert = z.infer<typeof spendingAlertSchema>;

function describe({ period, percent, spentUsd, capUsd }: SpendingAlert) {
  const spent = `$${spentUsd.toFixed(2)} of $${capUsd}`;
  const when = period === "day" ? "today" : "this month";
  return percent >= 100
    ? `AI is paused: Composer has spent ${spent} ${when}`
    : `Composer has spent ${percent}% of its AI budget ${when} (${spent})`;
}

async function sendSpendingAlert(alert: SpendingAlert) {
  const subject = describe(alert);
  await emailOwner(
    subject,
    `${subject}.\n\nThe limits are in the ai_limits table. At 100%, new AI requests stop until the ${alert.period} is over or you raise the limit.`,
  );
}

/**
 * Emails whoever runs Composer when spending passes a mark. The database names each mark
 * only once. It never throws: a lost email must not fail the request that crossed the mark.
 */
export async function sendSpendingAlerts(alerts: readonly SpendingAlert[]) {
  await Promise.all(alerts.map(sendSpendingAlert));
}
