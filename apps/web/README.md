# Composer's website

A Next.js app with the public site and accounts. `npm run dev:web` starts it. Without any settings, everything works but signing in and joining the waitlist.

## Set up accounts

Accounts run on [Supabase](https://supabase.com). The tables are in [`packages/database`](../../packages/database/README.md).

Put these in `apps/web/.env.local`. Vercel's Supabase integration sets the same names.

| Name | What it is |
| --- | --- |
| `SUPABASE_URL` | The address of the Supabase project |
| `SUPABASE_PUBLISHABLE_KEY` | Acts as a visitor, or as whoever is signed in |
| `SUPABASE_SECRET_KEY` | Can read and change everything. Keep it on the server |

To run Supabase on your own computer, use `npx supabase start` in `packages/database`. It needs Docker, prints the keys, and has most of the settings below already.

A hosted project needs these, in its dashboard:

1. **URL configuration:** the site's address, and `<address>/auth/callback` as a redirect URL. Add `?next=*` to it as a second one.
2. **Email:** your own SMTP server, because Supabase's only writes to its own team. Then use [`code.html`](../../packages/database/supabase/templates/code.html) for both "Confirm sign up" and "Magic link", so people get a code and not a link.
3. **Google:** a client id and secret from Google Cloud.
4. **IP address forwarding:** on. Without it, the limit on sign-ins counts all visitors together, since they all come from our server.
5. **OAuth server:** on, with `/oauth/consent` as its path and dynamic registration off. Register one public client named Composer, with `composer://auth/callback` as its redirect address. The desktop app signs in with it. Put its client id in `COMPOSER_OAUTH_CLIENT_ID`.

## Sign in from the desktop app

Set `COMPOSER_SERVER_URL` to this site's address when you build or start the desktop app. Without it, the app shows nothing about accounts. It asks `/api/desktop/sign-in` for the rest, so changing a Supabase project needs no new build of the app.

On a Mac, only a packaged app can receive the `composer://` link that ends a sign-in. With `npm run dev`, the browser can't open it.

## Set up AI

People with a Composer account can use AI without a key of their own, and pay with credits. These routes answer the desktop app:

| Route | What it does |
| --- | --- |
| `POST /api/ai/chat` | One step of a chat, through [Vercel's AI Gateway](https://vercel.com/docs/ai-gateway) |
| `POST /api/ai/music` | A song, an edit or a new part from Google's Lyria |
| `GET /api/ai/credits` | What is left to spend |

| Name | What it is |
| --- | --- |
| `AI_GATEWAY_API_KEY` | Pays for chat. A site on Vercel doesn't need it |
| `GEMINI_API_KEY` | Pays for Lyria, which the Gateway doesn't have |
| `RESEND_API_KEY`, `SPENDING_ALERTS_TO` | Email you at 50%, 80% and 100% of a spending cap, through [Resend](https://resend.com). Without them, alerts are only in the logs |
| `SPENDING_ALERTS_FROM` | The sender of those emails. Without it, Resend only writes to the owner of the Resend account |
| `VERCEL_SUPPORT_LARGE_REQUEST_BODY` | Set it to `1`, so that people can send Lyria more than 4.5 MB of audio. It is in beta and needs a function with 4 GB of memory |

Every request sets credits aside first and is charged its real cost afterwards. The database decides whether it may run, and [its README](../../packages/database/README.md#credits-and-spending) says how to change the caps, stop all AI or block an account. As a second safety net, also set a budget at the AI Gateway and at Google. The Gateway's lets the request that crosses it finish.

Music takes minutes, so its route runs for up to 800 seconds. Vercel allows that from its Pro plan on.

## Set up AI

People with a Composer account can use AI without a key of their own, and pay with credits. These routes answer the desktop app:

| Route | What it does |
| --- | --- |
| `POST /api/ai/chat` | One step of a chat, through [Vercel's AI Gateway](https://vercel.com/docs/ai-gateway) |
| `POST /api/ai/music` | A song, an edit or a new part from Google's Lyria |
| `GET /api/ai/credits` | What is left to spend |

| Name | What it is |
| --- | --- |
| `AI_GATEWAY_API_KEY` | Pays for chat. A site on Vercel doesn't need it |
| `GEMINI_API_KEY` | Pays for Lyria, which the Gateway doesn't have |
| `RESEND_API_KEY`, `SPENDING_ALERTS_TO` | Email you at 50%, 80% and 100% of a spending cap, through [Resend](https://resend.com). Without them, alerts are only in the logs |
| `SPENDING_ALERTS_FROM` | The sender of those emails. Without it, Resend only writes to the owner of the Resend account |
| `VERCEL_SUPPORT_LARGE_REQUEST_BODY` | Set it to `1`, so that people can send Lyria more than 4.5 MB of audio. It is in beta and needs a function with 4 GB of memory |

Every request sets credits aside first and is charged its real cost afterwards. The database decides whether it may run, and [its README](../../packages/database/README.md#credits-and-spending) says how to change the caps, stop all AI or block an account. As a second safety net, also set a budget at the AI Gateway and at Google. The Gateway's lets the request that crosses it finish.

Music takes minutes, so its route runs for up to 800 seconds. Vercel allows that from its Pro plan on.

## Who is signed in

- Pages and server actions call `currentAccount()` from `lib/account.ts`.
- API routes call `accountOfRequest(request)`. It accepts the website's cookie and the desktop app's token.
- Check it in every action and route. A page that hides a button protects nothing.
