import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

beforeEach(() => db.exec("delete from public.trial_claims; update public.ai_limits set welcome_accounts = 100"));

/** Signs up and claims, and returns the credits that gave. */
async function join(email: string, network: string | null = null) {
  const account = await signUp(db, email);
  const claim = "select public.claim_trial_credits($1, 50, $2)";
  await queryAs(db, "service_role", claim, [account, network]);
  await queryAs(db, "service_role", claim, [account, network]);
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

it("gives the first accounts $20, and everyone after them the usual credits", async () => {
  await db.exec("update public.ai_limits set welcome_accounts = 2");
  expect(await join("dee@example.com", "network 1")).toBe(2000);
  expect(await join("eli@example.com", "network 2")).toBe(2000);
  expect(await join("fay@example.com", "network 3")).toBe(50);
});

it("doesn't free a place when someone deletes their account, or give them another", async () => {
  await db.exec("update public.ai_limits set welcome_accounts = 1");
  expect(await join("gus@example.com", "network 1")).toBe(2000);
  await db.query("delete from auth.users where email = 'gus@example.com'");
  expect(await join("gus@example.com", "network 2")).toBe(0);
  expect(await join("hal@example.com", "network 3")).toBe(50);
});

it("gives one person with many mailboxes the $20 once, without using up places", async () => {
  await db.exec("update public.ai_limits set welcome_accounts = 2");
  expect(await join("ivy@example.com", "network 1")).toBe(2000);
  expect(await join("ivy@example.org", "network 1")).toBe(50);
  expect(await join("jo@example.com", "network 2")).toBe(2000);
});
