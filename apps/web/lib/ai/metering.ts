import "server-only";
import { createHmac } from "node:crypto";

import { creditBalanceSchema, type CreditBalance } from "@composer/cloud/credits";
import { z } from "zod";

import { accountOfRequest } from "../account";
import { serverClient } from "../supabase/clients";
import { requireSupabaseSettings } from "../supabase/settings";
import { ledgerReasonSchema, Refusal } from "./refusal";
import { sendSpendingAlerts, spendingAlertSchema } from "./spending-alerts";

const MICROS_PER_USD = 1_000_000;
/** Rounds up, but not for the noise in 0.1 * 3. */
const toMicros = (usd: number) => Math.ceil(Number((usd * MICROS_PER_USD).toFixed(3)));

const alertsSchema = z.array(spendingAlertSchema);

const reservationSchema = z.discriminatedUnion("allowed", [
  z.object({ allowed: z.literal(true), requestId: z.string(), heldMicros: z.number() }),
  z.object({
    allowed: z.literal(false),
    reason: ledgerReasonSchema,
    alerts: alertsSchema.optional(),
  }),
]);

const settlementSchema = z.object({ alerts: alertsSchema });

async function ledger(name: string, params: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await serverClient().rpc(name, params);
  if (error) throw error;
  return data;
}

/** Tells apart where requests come from, without keeping the address itself. */
function networkOf(request: Request): string {
  return createHmac("sha256", requireSupabaseSettings().SUPABASE_SECRET_KEY)
    .update(request.headers.get("x-real-ip") ?? "unknown")
    .digest("hex");
}

export async function requireAccountId(request: Request): Promise<string> {
  const account = await accountOfRequest(request);
  if (!account) throw new Refusal("signed_out");
  return account.id;
}

export interface PlannedRequest {
  kind: "chat" | "music";
  provider: string;
  model: string;
  /** Without this much set aside, there is no point in starting. */
  leastUsd: number;
  mostUsd: number;
}

export interface MeteredRequest {
  /** The most that this request may cost. */
  heldUsd: number;
  /** Charges what it really cost. A failed request is free for the account, but counts toward our cap. */
  settle(outcome: { succeeded: boolean; usd: number; usage?: object }): Promise<void>;
}

/** Sets credits aside for a request, or throws the reason why it can't run. */
export async function meter(
  request: Request,
  accountId: string,
  { kind, provider, model, leastUsd, mostUsd }: PlannedRequest,
): Promise<MeteredRequest> {
  const reservation = reservationSchema.parse(
    await ledger("reserve_ai_request", {
      p_account: accountId,
      p_network: networkOf(request),
      p_kind: kind,
      p_provider: provider,
      p_model: model,
      p_least_micros: toMicros(leastUsd),
      p_most_micros: toMicros(mostUsd),
    }),
  );
  if (!reservation.allowed) {
    await sendSpendingAlerts(reservation.alerts ?? []);
    throw new Refusal(reservation.reason);
  }
  const { requestId, heldMicros } = reservation;
  return {
    heldUsd: heldMicros / MICROS_PER_USD,
    async settle({ succeeded, usd, usage }) {
      try {
        const { alerts } = settlementSchema.parse(
          await ledger("finish_ai_request", {
            p_request: requestId,
            p_succeeded: succeeded,
            p_cost_micros: toMicros(usd),
            p_usage: usage ?? null,
          }),
        );
        await sendSpendingAlerts(alerts);
      } catch (error) {
        // The person still gets their answer. The database releases what was held later.
        console.error(`AI request ${requestId} could not be settled at $${usd}:`, error);
      }
    },
  };
}

export async function creditBalance(accountId: string): Promise<CreditBalance> {
  return creditBalanceSchema.parse(await ledger("credit_balance", { p_account: accountId }));
}
