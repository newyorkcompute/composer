# @composer/database

The database behind Composer accounts: who signed up, which plan they pay for, and what their AI requests cost. It runs on [Supabase](https://supabase.com), which is Postgres with sign-in built in. The free editor doesn't need it.

- `supabase/migrations` holds every change to the database, in order. Never edit one that is already on `main`. Add a new one, named `<year><month><day><hour><minute><second>_<subject>.sql`.
- `src/test-database.ts` starts a real Postgres in memory with every migration applied, so tests need no Docker and no account.

## Rules

- Turn on row level security for every table, and take back the rights that Supabase gives to `anon` and `authenticated` by default. People may read their own rows. Only the server, as `service_role`, writes.
- Do the same for functions. One marked `security definer` also needs `set search_path = ''`.
- Test each rule as the person it applies to, with `queryAs`.

## Credits and spending

One credit is one cent of what the AI companies charge us. The server calls these as `service_role`:

| Function | What it does |
| --- | --- |
| `add_credits`, `take_back_credits`, `expire_credits` | Follow payments, refunds and changes of plan. Repeating one changes nothing. |
| `reserve_ai_request` | Sets aside the most a request can cost, or says why it can't run. |
| `finish_ai_request` | Charges the real cost and gives back the rest. |
| `credit_balance` | What an account has left. |

Never ask an AI company for anything without a reservation. These limits are checked there, one request at a time, so requests sent together can't get past them.

You can change the limits by hand, in the Supabase dashboard:

- `ai_limits` has one row with the daily and monthly cap for everyone, the smaller cap for free credits, how much of their free credits one account can use in a day, how fast people can ask, how much one account's failed requests may cost us in a day, and how many accounts get how many welcome credits. Set `paused` to stop all AI. Raise the cap before selling more credits than it covers.
- A row in `paused_accounts` stops AI for one account.
- `ai_requests` records what each request cost. It keeps no prompts and no audio. The scrambled network address in it, and in `song_reports` and `profile_reports`, is erased with the first new AI request after 30 days. The privacy page says so.

## Test it

```sh
npx nx run database:test
```

To run all of Supabase on your computer, with sign-in, you need Docker:

```sh
cd packages/database
npx supabase start
```
