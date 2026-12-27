import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.close());

const END = "select public.end_session($1, $2)";

async function startSession(account: string) {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.sessions (user_id) values ($1) returning id",
    [account],
  );
  return rows[0].id;
}

const sessions = async () =>
  (await db.query<{ id: string }>("select id from auth.sessions order by id")).rows.map(({ id }) => id);

it("ends one session of the account it belongs to", async () => {
  const [ana, ben] = [await signUp(db, "ana@example.com"), await signUp(db, "ben@example.com")];
  const [mac, website] = [await startSession(ana), await startSession(ana)];

  await queryAs(db, "service_role", END, [ben, mac]);
  expect(await sessions()).toEqual([mac, website].sort());
  await queryAs(db, "service_role", END, [ana, mac]);
  expect(await sessions()).toEqual([website]);
  await expect(queryAs(db, { account: ana }, END, [ana, website])).rejects.toThrow(/permission denied/);
});
