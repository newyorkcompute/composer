# Database package

`packages/database` holds the tables behind accounts, subscriptions, credits and AI spending, as Supabase migrations. Its README has the rules for who may read and write what.

- Tests run the real SQL in memory. Never point one at a hosted database.
- Don't edit a migration that is on `main`. Add another.
- A migration that adds a table has to `grant` each role the rights it needs, and no more. The hosted database gives none by default. The one in the tests gives all of them, so tests pass without a grant.
- The server reserves credits with `reserve_ai_request` before every paid AI request, and settles it with `finish_ai_request`. That is also where the spending cap is enforced.

The `supabase` and `supabase-postgres-best-practices` skills apply here. Where they disagree with this file or [the website's](../../apps/web/AGENTS.md), these files win.
