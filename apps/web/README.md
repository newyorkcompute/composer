# Composer's website

A Next.js app with the public site and accounts. `npm run dev:web` starts it. Without any settings, everything works but signing in.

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

## Who is signed in

- Pages and server actions call `currentAccount()` from `lib/account.ts`.
- API routes call `accountOfRequest(request)`. It accepts the website's cookie and the desktop app's token.
- Check it in every action and route. A page that hides a button protects nothing.
