import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";

const MIGRATIONS = path.join(import.meta.dirname, "../supabase/migrations");

/** The parts of Supabase that our migrations use: its roles, the users table, and who is asking. */
const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  -- Supabase gives these to every new table and function, so a migration has to take them back.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

/** A real Postgres in memory, with every migration applied. Close it after use. */
export async function createTestDatabase(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(SUPABASE);
  const versions = new Set<string>();
  for (const file of (await readdir(MIGRATIONS)).sort()) {
    // Supabase knows a migration by its number, so it stops at a second one with the same.
    const version = file.split("_")[0];
    if (versions.has(version)) throw new Error(`Two migrations are numbered ${version}. Rename ${file}.`);
    versions.add(version);
    await db.exec(await readFile(path.join(MIGRATIONS, file), "utf8"));
  }
  return db;
}

/** Signs someone up and returns their account id. */
export async function signUp(db: PGlite, email: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "insert into auth.users (email) values ($1) returning id",
    [email],
  );
  return rows[0].id;
}

type Caller = "anon" | "service_role" | { account: string };

/** Runs one query with the rights of a visitor, our server, or someone signed in. */
export async function queryAs<Row>(
  db: PGlite,
  caller: Caller,
  sql: string,
  params: unknown[] = [],
): Promise<Row[]> {
  const role = typeof caller === "string" ? caller : "authenticated";
  const account = typeof caller === "string" ? "" : caller.account;
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [account]);
    await tx.exec(`set local role ${role}`);
    return (await tx.query<Row>(sql, params)).rows;
  });
}
