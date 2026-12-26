import "server-only";
import { z } from "zod";

import { serverClient } from "./supabase/clients";

const planSchema = z.enum(["free", "plus", "pro", "past_due"]);

export type Plan = z.infer<typeof planSchema>;

export const PLAN_NAMES: Record<Plan, string> = {
  free: "Composer Free",
  plus: "Composer Plus",
  pro: "Composer Pro",
  past_due: "Payment needed",
};

export async function accountPlan(accountId: string): Promise<Plan> {
  const { data, error } = await serverClient().rpc("account_plan", { p_account: accountId });
  if (error) throw error;
  return planSchema.parse(data);
}
