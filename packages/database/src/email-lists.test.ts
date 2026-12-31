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

describe("the computer on the updates list", () => {
  const join = (computer: string) =>
    queryAs(
      db,
      "service_role",
      `insert into updates_list (email, computer) values ('linus@example.com', $1)
       on conflict (email) do update set email = excluded.email, computer = excluded.computer`,
      [computer],
    );
  const saved = () =>
    queryAs<{ computer: string; joined_at: Date }>(
      db,
      "service_role",
      "select computer, joined_at from updates_list where email = 'linus@example.com'",
    );

  it("changes when someone joins again, and their first date stays", async () => {
    await join("windows");
    const [first] = await saved();
    await join("linux");

    expect(await saved()).toEqual([{ computer: "linux", joined_at: first.joined_at }]);
  });

  it("is one that the form offers", async () => {
    await expect(join("amiga")).rejects.toThrow("updates_list_computer_check");
  });
});
