import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(() => db.close());

describe.each(["waitlist", "updates_list", "credits_list"])("the table %s", (table) => {
  it("takes an address once, from our server", async () => {
    const join = `insert into ${table} (email) values ('ada@example.com') on conflict do nothing`;
    await queryAs(db, "service_role", join);
    await queryAs(db, "service_role", join);

    expect(await queryAs(db, "service_role", `select email from ${table}`)).toEqual([
      { email: "ada@example.com" },
    ]);
  });

  it("is closed to visitors and to people who are signed in", async () => {
    const account = await signUp(db, `grace-${table}@example.com`);
    for (const caller of ["anon", { account }] as const) {
      await expect(queryAs(db, caller, `select * from ${table}`)).rejects.toThrow("denied");
      await expect(
        queryAs(db, caller, `insert into ${table} (email) values ('x@example.com')`),
      ).rejects.toThrow("denied");
    }
  });

  it("refuses a second spelling of the same address", async () => {
    await expect(
      queryAs(db, "service_role", `insert into ${table} (email) values ('Ada@example.com')`),
    ).rejects.toThrow(`${table}_email_check`);
  });
});
