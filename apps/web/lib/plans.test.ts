import { expect, it } from "vitest";
import { estimateUse, PLANS } from "./plans";

it("estimates what a plan's credits pay for", () => {
  expect(estimateUse(800, 100)).toEqual({ musicRequests: 80, chatMessages: 0 });
  expect(estimateUse(800, 0)).toEqual({ musicRequests: 0, chatMessages: 70 });
  expect(estimateUse(150, 0)).toEqual({ musicRequests: 0, chatMessages: 13 });
  expect(estimateUse(2500, 50)).toEqual({ musicRequests: 125, chatMessages: 110 });
});

it("keeps what the Pro plan promises next to Plus", () => {
  const [plus, pro] = ["plus", "pro"].map((id) => PLANS.find((plan) => plan.id === id)!);
  expect(pro.credits / plus.credits).toBeGreaterThanOrEqual(3);
  expect(pro.credits / pro.price / (plus.credits / plus.price)).toBe(1.25);
});
