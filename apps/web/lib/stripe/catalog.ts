/**
 * What Composer sells. scripts/set-up-stripe.ts puts it into Stripe under these product ids,
 * so a payment says what it was for, even after its price changes.
 */
export const PLANS = {
  plus: { product: "composer_plus", name: "Composer Plus", dollars: 20, credits: 800 },
  pro: { product: "composer_pro", name: "Composer Pro", dollars: 50, credits: 2500 },
} as const;

export const TOP_UP = { product: "composer_credits", name: "400 AI credits", dollars: 10, credits: 400 } as const;

/** Free, once for each person. The first accounts get more: see welcome_credits in the database. */
export const TRIAL_CREDITS = 150;

export type PaidPlan = keyof typeof PLANS;

export const isPaidPlan = (value: unknown): value is PaidPlan => value === "plus" || value === "pro";

export function planOfProduct(product: string): PaidPlan | null {
  if (product === PLANS.plus.product) return "plus";
  return product === PLANS.pro.product ? "pro" : null;
}
