import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(() => db.close());

describe("the waitlist", () => {
  it("takes an address once, from our server", async () => {
    const join = `insert into waitlist (email) values ('ada@example.com') on conflict do nothing`;
    await queryAs(db, "service_role", join);
    await queryAs(db, "service_role", join);

    expect(await queryAs(db, "service_role", "select email from waitlist")).toEqual([
      { email: "ada@example.com" },
    ]);
  });

  it("is closed to visitors and to people who are signed in", async () => {
    const account = await signUp(db, "grace@example.com");
    for (const caller of ["anon", { account }] as const) {
      await expect(queryAs(db, caller, "select * from waitlist")).rejects.toThrow("denied");
      await expect(
        queryAs(db, caller, "insert into waitlist (email) values ('x@example.com')"),
      ).rejects.toThrow("denied");
    }
  });

  it("refuses a second spelling of the same address", async () => {
    await expect(
      queryAs(db, "service_role", "insert into waitlist (email) values ('Ada@example.com')"),
    ).rejects.toThrow("waitlist_email_check");
  });
});
