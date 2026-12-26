import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

/** Signs up and claims, and returns the credits that gave. */
async function join(email: string) {
  const account = await signUp(db, email);
  const claim = "select public.claim_trial_credits($1, 50)";
  await queryAs(db, "service_role", claim, [account]);
  await queryAs(db, "service_role", claim, [account]);
  const [{ balance }] = await queryAs<{ balance: { trialMicros: number } }>(
    db,
    "service_role",
    "select public.credit_balance($1) as balance",
    [account],
  );
  return balance.trialMicros / 10_000;
}

it("gives each person free credits once, however they write their address", async () => {
  expect(await join("ana.lee@gmail.com")).toBe(50);
  expect(await join("analee+again@googlemail.com")).toBe(0);
  expect(await join("Ana.Lee@example.com")).toBe(50);
  expect(await join("ana.lee+2@example.com")).toBe(0);
  // Dots only mean nothing at Gmail.
  expect(await join("analee@example.com")).toBe(50);
});

it("remembers someone who deleted their account", async () => {
  expect(await join("bo@example.com")).toBe(50);
  await db.query("delete from auth.users where email = 'bo@example.com'");
  expect(await join("bo@example.com")).toBe(0);
});

it("keeps who claimed them from everyone but the server", async () => {
  const ana = await signUp(db, "cy@example.com");
  for (const sql of ["select * from public.trial_claims", `select public.claim_trial_credits('${ana}', 50)`]) {
    await expect(queryAs(db, { account: ana }, sql)).rejects.toThrow(/permission denied/);
  }
});
