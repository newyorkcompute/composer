# @composer/database

The database behind Composer accounts: who signed up and which plan they pay for. It runs on [Supabase](https://supabase.com), which is Postgres with sign-in built in. The free editor doesn't need it.

- `supabase/migrations` holds every change to the database, in order. Never edit one that is already on `main`. Add a new one, named `<year><month><day><hour><minute><second>_<subject>.sql`.
- `src/test-database.ts` starts a real Postgres in memory with every migration applied, so tests need no Docker and no account.

## Rules

- Turn on row level security for every table, and take back the rights that Supabase gives to `anon` and `authenticated` by default. People may read their own rows. Only the server, as `service_role`, writes.
- Do the same for functions. One marked `security definer` also needs `set search_path = ''`.
- Test each rule as the person it applies to, with `queryAs`.

## Test it

```sh
npx nx run database:test
```

To run all of Supabase on your computer, with sign-in, you need Docker:

```sh
cd packages/database
npx supabase start
```
