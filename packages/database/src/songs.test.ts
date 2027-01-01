import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, queryAs, signUp } from "./test-database";

let db: PGlite;
let people = 0;
let songs = 0;

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(() => db.close());

const asServer = <Row>(sql: string, params: unknown[] = []) => queryAs<Row>(db, "service_role", sql, params);

async function addPerson(): Promise<string> {
  people += 1;
  const account = await signUp(db, `person-${people}@example.com`);
  await asServer("insert into profiles (account_id, handle, name) values ($1, $2, 'Mara')", [account, `mara-${people}`]);
  return account;
}

async function startSong(account: string, changes: object = {}) {
  songs += 1;
  const id = String(songs).padStart(11, "0");
  const song = {
    id,
    title: "Long Way Home",
    description: "",
    lyrics: "",
    cover: "rain-check",
    seconds: 59,
    loudness: [0, 50, 100],
    ai_companies: ["acemusic"],
    is_listed: true,
    ...changes,
  };
  const [row] = await asServer<{ ok: boolean }>("select start_song($1, $2) as ok", [account, song]);
  return { id, ok: row.ok };
}

const comment = async (account: string, song: string) =>
  (await asServer<{ id: string | null }>("select start_comment($1, $2, 12, 'Nice') as id", [account, song]))[0].id;

describe("what people can reach themselves", () => {
  it.each(["profiles", "songs", "song_likes", "song_comments", "song_reports", "song_turns", "follows", "profile_reports"])("is not %s", async (table) => {
    const account = await addPerson();
    for (const caller of ["anon", { account }] as const) {
      await expect(queryAs(db, caller, `select * from ${table}`)).rejects.toThrow("denied");
    }
  });

  it("is none of the functions", async () => {
    const account = await addPerson();
    for (const call of [
      "take_song_turn(gen_random_uuid(), 'song', 1, 1)",
      "start_song(gen_random_uuid(), '{}')",
      "start_comment(gen_random_uuid(), 'x', 1, 'x')",
      "report_song('x', null, 'spam', '', null, 'x')",
      "report_profile(gen_random_uuid(), 'spam', '', null, 'x')",
    ]) {
      await expect(queryAs(db, { account }, `select ${call}`)).rejects.toThrow("denied");
    }
  });
});

describe("start_song", () => {
  it("waits for the file before the song is published", async () => {
    const { id } = await startSong(await addPerson());
    expect(await asServer("select title, published_at, hidden_at from songs where id = $1", [id])).toEqual([
      { title: "Long Way Home", published_at: null, hidden_at: null },
    ]);
  });

  it("stops at 10 songs a day for each person", async () => {
    const mara = await addPerson();
    for (let count = 0; count < 10; count += 1) expect((await startSong(mara)).ok).toBe(true);
    expect((await startSong(mara)).ok).toBe(false);
    expect((await startSong(await addPerson())).ok).toBe(true);
    await asServer("update song_turns set created_at = now() - interval '25 hours' where account_id = $1", [mara]);
    expect((await startSong(mara)).ok).toBe(true);
  });

  it("keeps the genre, which older versions of the app don't send", async () => {
    const mara = await addPerson();
    const { id: withGenre } = await startSong(mara, { genre: "R&B" });
    const { id: without } = await startSong(mara);
    const genreOf = (id: string) => asServer("select genre from songs where id = $1", [id]);
    expect(await genreOf(withGenre)).toEqual([{ genre: "R&B" }]);
    expect(await genreOf(without)).toEqual([{ genre: "" }]);
  });

  it("keeps their own cover, which older versions of the app don't send", async () => {
    const mara = await addPerson();
    const own = { cover_picture: `${"a".repeat(22)}.jpg`, cover_color: "#2b4e7a" };
    const { id: withOwn } = await startSong(mara, own);
    const { id: without } = await startSong(mara);
    const coverOf = (id: string) => asServer("select cover_picture, cover_color from songs where id = $1", [id]);
    expect(await coverOf(withOwn)).toEqual([own]);
    expect(await coverOf(without)).toEqual([{ cover_picture: null, cover_color: null }]);
  });

  it("can't publish a song by setting a time of its own", async () => {
    const { id } = await startSong(await addPerson(), { published_at: "2027-01-01T00:00:00Z" });
    expect(await asServer("select published_at from songs where id = $1", [id])).toEqual([{ published_at: null }]);
  });
});

describe("start_comment", () => {
  it("keeps a comment waiting", async () => {
    const { id: song } = await startSong(await addPerson());
    const id = await comment(await addPerson(), song);
    expect(await asServer("select text, posted_at from song_comments where id = $1", [id])).toEqual([
      { text: "Nice", posted_at: null },
    ]);
  });

  it("stops at 10 comments in 10 minutes and 50 a day", async () => {
    const { id: song } = await startSong(await addPerson());
    const teo = await addPerson();
    const makeOlder = () => asServer("update song_turns set created_at = created_at - interval '11 minutes' where account_id = $1", [teo]);
    for (let round = 0; round < 5; round += 1) {
      for (let count = 0; count < 10; count += 1) expect(await comment(teo, song)).not.toBeNull();
      if (round === 0) expect(await comment(teo, song)).toBeNull();
      await makeOlder();
    }
    expect(await comment(teo, song)).toBeNull();
  });
});

it("counts what someone deleted toward their limits", async () => {
  const { id: song } = await startSong(await addPerson());
  const teo = await addPerson();
  for (let count = 0; count < 10; count += 1) {
    await asServer("delete from song_comments where id = $1", [await comment(teo, song)]);
    await asServer("delete from songs where id = $1", [(await startSong(teo)).id]);
  }
  expect(await comment(teo, song)).toBeNull();
  expect((await startSong(teo)).ok).toBe(false);
});

it("stops at 20 reports a day from one network", async () => {
  const { id } = await startSong(await addPerson());
  const report = async (network: string) =>
    (await asServer<{ ok: boolean }>("select report_song($1, null, 'copyright', '', null, $2) as ok", [id, network]))[0].ok;
  for (let count = 0; count < 20; count += 1) expect(await report("home")).toBe(true);
  expect(await report("home")).toBe(false);
  expect(await report("office")).toBe(true);
});

it("stops at 20 reports about people a day from one network", async () => {
  const mara = await addPerson();
  const report = async (network: string) =>
    (await asServer<{ ok: boolean }>("select report_profile($1, 'impersonation', '', null, $2) as ok", [mara, network]))[0].ok;
  for (let count = 0; count < 20; count += 1) expect(await report("library")).toBe(true);
  expect(await report("library")).toBe(false);
  expect(await report("hotel")).toBe(true);
});

it("lets nobody follow themselves", async () => {
  const mara = await addPerson();
  await expect(asServer("insert into follows values ($1, $1)", [mara])).rejects.toThrow("check");
});

it("forgets where a report came from after 30 days", async () => {
  const mara = await addPerson();
  const { id } = await startSong(mara);
  await asServer("select report_song($1, null, 'spam', '', null, 'cafe')", [id]);
  await asServer("select report_profile($1, 'spam', '', null, 'cafe')", [mara]);
  await db.query("update song_reports set created_at = now() - interval '31 days' where song_id = $1", [id]);
  await db.query("update profile_reports set created_at = now() - interval '31 days' where account_id = $1", [mara]);
  await asServer("select add_credits($1, 'top_up', 100, 'forget-networks')", [mara]);
  await asServer("select reserve_ai_request($1, 'home', 'chat', 'openai', 'gpt', 10000, 10000)", [mara]);
  expect(await asServer("select network from song_reports where song_id = $1", [id])).toEqual([{ network: "" }]);
  expect(await asServer("select network from profile_reports where account_id = $1", [mara])).toEqual([{ network: "" }]);
});

it("deletes what someone made together with their account", async () => {
  const mara = await addPerson();
  const teo = await addPerson();
  const { id } = await startSong(mara);
  await comment(teo, id);
  await asServer("insert into song_likes (song_id, account_id) values ($1, $2)", [id, teo]);
  await asServer("insert into follows (follower_id, followed_id) values ($1, $2), ($2, $1)", [teo, mara]);
  await db.query("delete from auth.users where id = $1", [teo]);
  expect(await asServer("select 1 from song_comments where song_id = $1", [id])).toEqual([]);
  expect(await asServer("select 1 from song_likes where song_id = $1", [id])).toEqual([]);
  expect(await asServer("select 1 from follows where $1 in (follower_id, followed_id)", [mara])).toEqual([]);
  await db.query("delete from auth.users where id = $1", [mara]);
  expect(await asServer("select 1 from songs where id = $1", [id])).toEqual([]);
});
