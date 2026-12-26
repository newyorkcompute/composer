import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;
let ana: string;
let people = 0;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());
beforeEach(async () => {
  ana = await signUp(db, `ana${people++}@example.com`);
});

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const startMonth = (credits: number, invoice: string, endsInDays: number) =>
  queryAs(db, "service_role", "select public.start_plan_credits($1, $2, $3, $4)", [
    ana,
    credits,
    `in_${ana}_${invoice}`,
    inDays(endsInDays),
  ]);

const addCredits = (source: string, credits: number, expiresAt: string | null) =>
  queryAs(db, "service_role", "select public.add_credits($1, $2, $3, $4, $5)", [
    ana,
    source,
    credits,
    `${source}_${ana}`,
    expiresAt,
  ]);

async function creditsLeft() {
  const [{ balance }] = await queryAs<{ balance: { totalMicros: number } }>(
    db,
    "service_role",
    "select public.credit_balance($1) as balance",
    [ana],
  );
  return balance.totalMicros / 10_000;
}

describe("start_plan_credits", () => {
  it("replaces last month's credits instead of adding to them", async () => {
    await startMonth(800, "december", 1);
    await startMonth(800, "january", 31);
    expect(await creditsLeft()).toBe(800);
  });

  it("ends the smaller plan's credits after an upgrade", async () => {
    await startMonth(800, "plus", 20);
    await startMonth(2500, "pro", 31);
    expect(await creditsLeft()).toBe(2500);
  });

  it("keeps the newest month when invoices arrive twice or out of order", async () => {
    await startMonth(2500, "pro", 31);
    await startMonth(800, "plus", 20);
    await startMonth(2500, "pro", 31);
    expect(await creditsLeft()).toBe(2500);
  });

  it("leaves bought credits and those given by hand", async () => {
    await addCredits("top_up", 400, null);
    await addCredits("plan", 100, inDays(5));
    await startMonth(800, "december", 1);
    await startMonth(800, "january", 31);
    expect(await creditsLeft()).toBe(1300);
  });

  it("is only for the server", async () => {
    await expect(
      queryAs(db, { account: ana }, "select public.start_plan_credits($1, 800, 'in_1', now())", [ana]),
    ).rejects.toThrow(/permission denied/);
  });
});
