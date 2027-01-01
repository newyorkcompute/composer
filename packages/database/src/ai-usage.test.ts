import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

const CREDIT = 10_000;
const DOLLAR = 100 * CREDIT;

let db: PGlite;
let ana: string;
let ben: string;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`
    delete from auth.users;
    delete from public.ai_requests;
    delete from public.ai_spending_days;
    delete from public.ai_spending_alerts;
    delete from public.ai_limits;
    insert into public.ai_limits default values;
  `);
  ana = await signUp(db, "ana@example.com");
  ben = await signUp(db, "ben@example.com");
});

async function call<Result>(name: string, ...params: unknown[]): Promise<Result> {
  const places = params.map((_, index) => `$${index + 1}`).join(", ");
  const [row] = await queryAs<{ result: Result }>(
    db,
    "service_role",
    `select public.${name}(${places}) as result`,
    params,
  );
  return row.result;
}

let references = 0;
/** Adds credits and returns their reference. */
async function add(
  account: string,
  credits: number,
  { source = "top_up", expiresAt = null as string | null } = {},
) {
  const reference = `test:${++references}`;
  await call("add_credits", account, source, credits, reference, expiresAt);
  return reference;
}

type Reservation =
  | { allowed: true; requestId: string; heldMicros: number }
  | { allowed: false; reason: string; alerts?: Alert[] };
type Alert = { period: string; percent: number; spentUsd: number; capUsd: number };

const reserve = (
  account: string,
  most: number,
  { least = most, kind = "chat", network = account } = {},
) => call<Reservation>("reserve_ai_request", account, network, kind, "lyria", "lyria-4", least, most);

async function reserved(...args: Parameters<typeof reserve>) {
  const reservation = await reserve(...args);
  if (!reservation.allowed) throw new Error(`Refused: ${reservation.reason}`);
  return reservation;
}

const finish = (requestId: string, cost: number, succeeded = true) =>
  call<{ chargedMicros: number; alerts: Alert[] }>("finish_ai_request", requestId, succeeded, cost);

/** One request from start to end. */
const spend = async (account: string, micros: number) =>
  finish((await reserved(account, micros)).requestId, micros);

const balance = (account: string) =>
  call<Record<"totalMicros" | "trialMicros" | "planMicros" | "topUpMicros", number> & {
    planEndsAt: string | null;
  }>("credit_balance", account);
const total = async (account: string) => (await balance(account)).totalMicros;

const setLimits = (changes: string) => db.exec(`update public.ai_limits set ${changes}`);
const makeOlder = (requestId: string, by: string) =>
  db.query("update public.ai_requests set created_at = created_at - $2::interval where id = $1", [
    requestId,
    by,
  ]);

async function spentToday() {
  const { rows } = await db.query<{ spent: number; trial: number }>(
    "select spent_micros as spent, trial_micros as trial from public.ai_spending_days",
  );
  return rows[0];
}

const IN_A_MONTH = new Date(Date.now() + 30 * 86_400_000).toISOString();
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();

describe("adding and removing credits", () => {
  it("adds nothing twice for the same payment", async () => {
    await call("add_credits", ana, "plan", 800, "invoice", IN_A_MONTH);
    await call("add_credits", ana, "plan", 800, "invoice", IN_A_MONTH);
    expect(await balance(ana)).toMatchObject({ totalMicros: 800 * CREDIT, planMicros: 800 * CREDIT });
  });

  it("drops plan credits when the month ends, and keeps the others", async () => {
    await add(ana, 800, { source: "plan", expiresAt: YESTERDAY });
    await add(ana, 400);
    await add(ana, 50, { source: "trial" });
    expect(await balance(ana)).toEqual({
      totalMicros: 450 * CREDIT,
      planMicros: 0,
      topUpMicros: 400 * CREDIT,
      trialMicros: 50 * CREDIT,
      planEndsAt: null,
    });
  });

  it("ends credits early on an upgrade", async () => {
    const plus = await add(ana, 800, { source: "plan", expiresAt: IN_A_MONTH });
    await call("expire_credits", plus);
    expect(await total(ana)).toBe(0);
  });

  it("takes credits back once per refund", async () => {
    const topUp = await add(ana, 400);
    await call("take_back_credits", topUp, 100, "refund-1");
    await call("take_back_credits", topUp, 100, "refund-1");
    expect(await total(ana)).toBe(300 * CREDIT);
  });

  it("takes spent credits off the next ones, also after the first expired", async () => {
    const plan = await add(ana, 100, { source: "plan", expiresAt: IN_A_MONTH });
    await spend(ana, 60 * CREDIT);
    await call("take_back_credits", plan, 100, "dispute");
    expect(await total(ana)).toBe(-60 * CREDIT);

    await db.exec(`update public.credit_grants set expires_at = '${YESTERDAY}'`);
    await add(ana, 100);
    expect(await total(ana)).toBe(40 * CREDIT);
    expect(await reserve(ana, 41 * CREDIT)).toMatchObject({ reason: "no_credits" });
    expect(await reserve(ana, 40 * CREDIT)).toMatchObject({ allowed: true });
  });

  it.each([
    ["take_back_credits", ["unknown", 1, "refund"]],
    ["expire_credits", ["unknown"]],
  ])("fails when %s runs before the payment was recorded", async (name, params) => {
    await expect(call(name, ...params)).rejects.toThrow("No credits were added for unknown");
  });
});

describe("paying for a request", () => {
  it("sets the most aside, then charges the real cost", async () => {
    await add(ana, 100);
    const { requestId, heldMicros } = await reserved(ana, 30 * CREDIT);
    expect(heldMicros).toBe(30 * CREDIT);
    expect(await total(ana)).toBe(70 * CREDIT);

    expect(await finish(requestId, 12_345)).toMatchObject({ chargedMicros: 12_345 });
    expect(await total(ana)).toBe(100 * CREDIT - 12_345);
    expect((await spentToday()).spent).toBe(12_345);
  });

  it("charges nothing for a failed request, but counts what it cost us", async () => {
    await add(ana, 100);
    const { requestId } = await reserved(ana, 30 * CREDIT);
    expect(await finish(requestId, 5 * CREDIT, false)).toMatchObject({ chargedMicros: 0 });
    expect(await total(ana)).toBe(100 * CREDIT);
    expect((await spentToday()).spent).toBe(5 * CREDIT);
  });

  it("never charges more than it set aside, and still counts the full cost", async () => {
    await add(ana, 100);
    const { requestId } = await reserved(ana, 10 * CREDIT);
    expect(await finish(requestId, 25 * CREDIT)).toMatchObject({ chargedMicros: 10 * CREDIT });
    expect((await spentToday()).spent).toBe(25 * CREDIT);
  });

  it("stops an account that costs us more than it pays, for a day and without stopping others", async () => {
    await add(ana, 1000);
    await add(ben, 1000);
    for (let count = 0; count < 2; count += 1) {
      const { requestId } = await reserved(ana, DOLLAR);
      await finish(requestId, DOLLAR, false);
    }
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "too_many_failures" });
    expect(await reserve(ben, CREDIT)).toMatchObject({ allowed: true });

    await db.exec("update public.ai_requests set created_at = created_at - interval '1 day'");
    expect(await reserve(ana, CREDIT)).toMatchObject({ allowed: true });
  });

  it("charges once when a request is settled twice", async () => {
    await add(ana, 100);
    const { requestId } = await reserved(ana, 10 * CREDIT);
    await finish(requestId, 10 * CREDIT);
    await finish(requestId, 10 * CREDIT);
    expect(await total(ana)).toBe(90 * CREDIT);
  });

  it("refuses a second request for credits that the first one holds", async () => {
    await add(ana, 10);
    await reserved(ana, 10 * CREDIT);
    expect(await reserve(ana, 10 * CREDIT)).toEqual({ allowed: false, reason: "no_credits" });
  });

  it("holds what is left when that is enough to start", async () => {
    await add(ana, 10);
    expect(await reserved(ana, 50 * CREDIT, { least: 2 * CREDIT })).toMatchObject({
      heldMicros: 10 * CREDIT,
    });
  });

  it("spends plan credits first and free ones last, and gives back in reverse", async () => {
    await add(ana, 10, { source: "trial" });
    await add(ana, 10);
    await add(ana, 10, { source: "plan", expiresAt: IN_A_MONTH });
    const { requestId } = await reserved(ana, 25 * CREDIT);
    expect(await balance(ana)).toMatchObject({
      planMicros: 0,
      topUpMicros: 0,
      trialMicros: 5 * CREDIT,
    });
    await finish(requestId, 12 * CREDIT);
    expect(await balance(ana)).toMatchObject({
      planMicros: 0,
      topUpMicros: 8 * CREDIT,
      trialMicros: 10 * CREDIT,
    });
  });

  it("returns the credits of a request that the server never settled", async () => {
    await add(ana, 100);
    const { requestId } = await reserved(ana, 30 * CREDIT);
    await makeOlder(requestId, "16 minutes");
    expect(await total(ana)).toBe(100 * CREDIT);
    // The cap assumes the worst, and a late answer changes nothing.
    expect(await finish(requestId, 1)).toMatchObject({ chargedMicros: 0 });
    expect(await total(ana)).toBe(100 * CREDIT);
  });

  it("keeps the record of a request when its account is deleted", async () => {
    await add(ana, 100);
    await spend(ana, CREDIT);
    await db.query("delete from auth.users where id = $1", [ana]);
    const { rows } = await db.query("select account_id, cost_micros from public.ai_requests");
    expect(rows).toEqual([{ account_id: null, cost_micros: CREDIT }]);
  });
});

describe("the cap on spending", () => {
  beforeEach(async () => {
    await add(ana, 100_000);
    await add(ben, 100_000);
  });

  it("starts at $20 a day and $200 a month, with $5 and $50 for free credits", async () => {
    const { rows } = await db.query(
      "select daily_usd, monthly_usd, trial_daily_usd, trial_monthly_usd from public.ai_limits",
    );
    expect(rows).toEqual([
      {
        daily_usd: "20.00",
        monthly_usd: "200.00",
        trial_daily_usd: "5.00",
        trial_monthly_usd: "50.00",
      },
    ]);
  });

  it("covers all accounts together, and counts running requests", async () => {
    await reserved(ana, 15 * DOLLAR);
    expect(await reserve(ben, 6 * DOLLAR)).toMatchObject({ reason: "spending_cap" });
    expect(await reserve(ben, 6 * DOLLAR, { least: DOLLAR })).toMatchObject({
      heldMicros: 5 * DOLLAR,
    });
  });

  it("frees what a request held but did not cost", async () => {
    const { requestId } = await reserved(ana, 20 * DOLLAR);
    await finish(requestId, DOLLAR);
    expect(await reserve(ben, 19 * DOLLAR)).toMatchObject({ allowed: true });
  });

  it("starts again the next day, until the month's cap", async () => {
    await db.exec(`
      insert into public.ai_spending_days
      select date_trunc('month', now() at time zone 'utc')::date - 1, 500 * ${DOLLAR}
    `);
    await setLimits("monthly_usd = 30");
    await spend(ana, 20 * DOLLAR);
    expect(await reserve(ana, CREDIT)).toMatchObject({ reason: "spending_cap" });

    // The same day, seen as another one of this month.
    await setLimits("daily_usd = 100");
    expect(await reserve(ana, 11 * DOLLAR)).toMatchObject({ reason: "spending_cap" });
    expect(await reserve(ana, 10 * DOLLAR)).toMatchObject({ allowed: true });
  });

  it("alerts once each at 50%, 80% and when requests stop", async () => {
    await setLimits("monthly_usd = 1000");
    expect((await spend(ana, 9 * DOLLAR)).alerts).toEqual([]);
    expect((await spend(ana, 2 * DOLLAR)).alerts).toEqual([
      { period: "day", percent: 50, spentUsd: 11, capUsd: 20 },
    ]);
    expect((await spend(ana, 8.5 * DOLLAR)).alerts).toMatchObject([{ percent: 80 }]);
    expect(await reserve(ana, DOLLAR)).toMatchObject({
      reason: "spending_cap",
      alerts: [{ period: "day", percent: 100, spentUsd: 19.5 }],
    });
    expect(await reserve(ana, DOLLAR)).toMatchObject({ alerts: [] });
  });

  it("alerts when spending lands exactly on a limit", async () => {
    await setLimits("monthly_usd = 1000");
    expect((await spend(ana, 10 * DOLLAR)).alerts).toMatchObject([{ percent: 50 }]);
    expect((await spend(ana, 10 * DOLLAR)).alerts).toMatchObject([{ percent: 80 }, { percent: 100 }]);
  });
});

describe("the smaller cap for free credits", () => {
  beforeEach(async () => {
    await setLimits("trial_daily_usd = 1");
    await add(ana, 1000, { source: "trial" });
    await add(ben, 1000, { source: "trial" });
  });

  it("stops free credits and leaves paid ones alone", async () => {
    await spend(ana, DOLLAR);
    expect(await reserve(ben, CREDIT)).toEqual({ allowed: false, reason: "trial_cap" });

    await add(ben, 200);
    expect(await reserve(ben, 2 * DOLLAR)).toMatchObject({ allowed: true });
    expect(await spentToday()).toEqual({ spent: 3 * DOLLAR, trial: DOLLAR });
  });

  it("does not count a request that paid credits cover", async () => {
    await add(ana, 200);
    await spend(ana, 2 * DOLLAR);
    expect(await spentToday()).toEqual({ spent: 2 * DOLLAR, trial: 0 });
    expect((await balance(ana)).trialMicros).toBe(1000 * CREDIT);
  });

  it("frees what a free request held but did not cost", async () => {
    const { requestId } = await reserved(ana, DOLLAR);
    await finish(requestId, CREDIT);
    expect(await spentToday()).toEqual({ spent: CREDIT, trial: CREDIT });
  });
});

describe("the free credits that one account can use in a day", () => {
  beforeEach(async () => {
    await setLimits("trial_daily_usd = 100, daily_usd = 100");
    await add(ana, 2000, { source: "trial" });
    await add(ben, 2000, { source: "trial" });
  });

  it("stops at $10, without stopping others", async () => {
    await spend(ana, 9 * DOLLAR);
    expect(await reserved(ana, 2 * DOLLAR, { least: CREDIT })).toMatchObject({ heldMicros: DOLLAR });
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "account_trial_cap" });
    expect(await total(ana)).toBe(10 * DOLLAR);
    expect(await reserve(ben, 10 * DOLLAR)).toMatchObject({ allowed: true });
  });

  it("starts again the next day", async () => {
    const { requestId } = await reserved(ana, 10 * DOLLAR);
    await finish(requestId, 10 * DOLLAR);
    await makeOlder(requestId, "1 day");
    expect(await reserve(ana, 10 * DOLLAR)).toMatchObject({ allowed: true });
  });

  it("counts what a request cost, not all that it held", async () => {
    const { requestId } = await reserved(ana, 10 * DOLLAR);
    await finish(requestId, DOLLAR);
    expect(await reserve(ana, 9 * DOLLAR)).toMatchObject({ allowed: true });
  });

  it("leaves paid credits alone", async () => {
    await spend(ana, 10 * DOLLAR);
    await add(ana, 1000);
    expect(await reserve(ana, 11 * DOLLAR)).toEqual({ allowed: false, reason: "account_trial_cap" });
    await spend(ana, 10 * DOLLAR);
    expect(await balance(ana)).toMatchObject({ topUpMicros: 0, trialMicros: 10 * DOLLAR });
  });

  it("doesn't hold for people on a paid plan", async () => {
    await call("save_subscription", "sub", ana, "plus", "active", IN_A_MONTH, null, YESTERDAY);
    await spend(ana, 15 * DOLLAR);
    expect(await reserve(ana, 6 * DOLLAR)).toEqual({ allowed: false, reason: "no_credits" });
    expect(await reserve(ana, 5 * DOLLAR)).toMatchObject({ allowed: true });
  });
});

describe("abuse prevention", () => {
  beforeEach(async () => {
    await add(ana, 1000);
    await add(ben, 1000);
  });

  it("limits how fast one account can ask", async () => {
    await setLimits("account_requests_per_minute = 2");
    const { requestId } = await reserved(ana, CREDIT);
    await finish(requestId, CREDIT);
    await spend(ana, CREDIT);
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "too_fast" });
    expect(await reserve(ben, CREDIT)).toMatchObject({ allowed: true });

    await makeOlder(requestId, "2 minutes");
    expect(await reserve(ana, CREDIT)).toMatchObject({ allowed: true });
  });

  it("limits how fast several accounts on one network can ask", async () => {
    await setLimits("network_requests_per_minute = 1");
    await reserved(ana, CREDIT, { network: "home" });
    expect(await reserve(ben, CREDIT, { network: "home" })).toMatchObject({ reason: "too_fast" });
    expect(await reserve(ben, CREDIT, { network: "office" })).toMatchObject({ allowed: true });
  });

  it("makes one piece of music at a time on Free, and three on a plan", async () => {
    await call("save_subscription", "sub", ben, "plus", "active", IN_A_MONTH, null, YESTERDAY);
    const music = { kind: "music" };
    await reserved(ana, CREDIT, music);
    expect(await reserve(ana, CREDIT, music)).toEqual({ allowed: false, reason: "too_many_at_once" });
    expect(await reserve(ana, CREDIT)).toMatchObject({ allowed: true });
    for (let count = 0; count < 3; count++) await reserved(ben, CREDIT, music);
    expect(await reserve(ben, CREDIT, music)).toMatchObject({ reason: "too_many_at_once" });
  });

  it("makes others wait only for a request that can run", async () => {
    await add(ana, 100);
    const waits = async (work: string, ...params: unknown[]) => {
      await db.exec("begin");
      try {
        await db.query(`select ${work}`, params);
        const { rows } = await db.query(
          "select from pg_locks where relation = 'public.ai_limits'::regclass and mode = 'RowShareLock'",
        );
        return rows.length > 0;
      } finally {
        await db.exec("rollback");
      }
    };
    const request = "public.reserve_ai_request($1, 'home', 'chat', 'openai', 'gpt', 10000, 10000)";
    expect(await waits(request, ana)).toBe(true);
    const cleo = await signUp(db, "cleo@example.com");
    expect(await waits(request, cleo)).toBe(false);
    expect(await waits("public.credit_balance($1)", ana)).toBe(false);
  });

  it("forgets networks after 30 days, with the next request", async () => {
    const { requestId: old } = await reserved(ana, CREDIT, { network: "home" });
    await finish(old, CREDIT);
    const { requestId: recent } = await reserved(ana, CREDIT, { network: "home" });
    await finish(recent, CREDIT);
    await makeOlder(old, "31 days");
    await makeOlder(recent, "29 days");
    await reserved(ben, CREDIT, { network: "office" });
    const { rows } = await db.query("select network from public.ai_requests order by created_at");
    expect(rows).toEqual([{ network: "" }, { network: "home" }, { network: "office" }]);
  });

  it("can pause one account", async () => {
    await db.query("insert into public.paused_accounts values ($1, 'Shared a login')", [ana]);
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "account_paused" });
    expect(await reserve(ben, CREDIT)).toMatchObject({ allowed: true });
  });

  it("can pause AI for everyone", async () => {
    await setLimits("paused = true");
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "ai_paused" });
  });

  it("pauses an account whose renewal failed, whatever credits it has", async () => {
    await call("save_subscription", "sub", ana, "plus", "past_due", IN_A_MONTH, null, YESTERDAY);
    expect(await reserve(ana, CREDIT)).toEqual({ allowed: false, reason: "payment_failed" });
  });
});

describe("who can see and change what", () => {
  it.each(["anon", "authenticated"])("keeps every table and function from %s", async (role) => {
    const { rows } = await db.query<{ name: string }>(
      `select relname as name from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r'
         and relname not in ('accounts', 'subscriptions')
         and has_table_privilege($1, oid, 'select, insert, update, delete')
       union all
       select proname from pg_proc
       where pronamespace = 'public'::regnamespace and proname <> 'account_plan'
         and has_function_privilege($1, oid, 'execute')`,
      [role],
    );
    expect(rows).toEqual([]);
  });
});
