# Database package

`packages/database` holds the tables behind accounts, subscriptions, credits and AI spending, as Supabase migrations. Its README has the rules for who may read and write what.

- Tests run the real SQL in memory. Never point one at a hosted database.
- Don't edit a migration that is on `main`. Add another.
- Supabase gives `anon` and `authenticated` every right on a new table or function, and Postgres lets `public` run a new function. So a migration that adds one has to `revoke` those first, then `grant` only what each role needs, also to `service_role`.
- The server reserves credits with `reserve_ai_request` before every paid AI request, and settles it with `finish_ai_request`. That is also where the spending cap is enforced.

The `supabase` and `supabase-postgres-best-practices` skills apply here. Where they disagree with this file or [the website's](../../apps/web/AGENTS.md), these files win.
