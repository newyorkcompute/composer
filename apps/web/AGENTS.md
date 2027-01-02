# Website

`apps/web` is a Next.js app: the public site, accounts, billing and the AI service. `npm run dev:web` starts it, and `npx nx run web:build` builds it.

- This version of Next.js is newer than what most models know. Search `node_modules/next/dist/docs/llms.txt` for the topic and read that page before writing code.
- Cache Components are on. Read cookies, headers and the database inside `<Suspense>`, or the build fails.
- Colors follow [the interface package's rules](../../packages/ui/AGENTS.md#colors). Colors and fonts come from `packages/ui/src/theme.css`, so the site and the app look alike. `app/globals.css` gets them, with their Tailwind names, from `@composer/ui/tailwind.css`. Don't import the desktop app's `globals.css`, which turns off page scrolling.
- The page has to work without API keys or a database, so that anyone can run and build it.
- Settings can be missing during a build. Before code that checks one to decide what a page shows, `await connection()`, or the build keeps the answer for everyone.
- After changing a page, run `npm run audit:web`, and add new public pages to `apps/web/scripts/audit.mjs`. Aim for 100 in every Lighthouse score. The check allows 95 for performance, because that depends on the computer.
- Blog posts are Markdown files in `posts`, whose README says how to write one. The repository is public, so get the maintainer's OK on a post before you push it to any branch.
- The pages of songs and people show what `lib/songs/public-pages.ts` has cached. After a change to a profile, song, comment, like or follower, renew `accountTag()`, or others keep seeing the old page. Put what depends on the viewer in its own `<Suspense>`, and never in the cache.
- People's pages are at the top of the site, as `/sid`. Before you add a page or folder there, add its name to `RESERVED_HANDLES` in `lib/songs/handles.ts`, and check that no profile in the live database has it.
- Keep public pages static. Read the address with `useSearchParams` in a small `<Suspense>`, as the sign-in form does, and not with `searchParams` in the page.
- Put a page's content in `<Page>`, or `<AccountMain>` in the account pages, so that it fades in and out. Link to a song or a person with `<SongLink>` or `<ProfileLink>`: they load the page ahead, move the picture to its new place, and show shimmering shapes if the page isn't there yet. For content that waits inside a page, use `<Loading>`.
- The tab icon is only `app/favicon.ico`: 7 slices at 16 px, where the logo's 13 would blur, and the logo itself from 32 px. Don't add an `icon.svg`, because Chrome would then show that one drawing on every screen.
- Play songs with `usePlayer` from `components/songs/Player.tsx`, which is around every page. A page with an `<audio>` of its own would stop when people leave it, or play on with no way to stop it.
- Load fonts with `next/font`, which keeps text from moving when the font arrives.
- `apps/web/README.md` says how accounts are set up, and how to know who is signed in.

# Stripe, Supabase, Vercel and Next.js

These companies' own skills cover the web service: `stripe-best-practices`, `supabase`, `supabase-postgres-best-practices`, `vercel-cli`, `vercel-functions`, `vercel-firewall`, `ai-gateway`, `vercel-react-best-practices` and `next-dev-loop`. For how to write Next.js code, read the docs that ship with it in `node_modules/next/dist/docs/`. Where a skill disagrees with this file, this file wins. The rules in the root [`AGENTS.md`](../../AGENTS.md#ask-first) on what to ask first and on secrets apply too. In this repo:

- Credits and usage are counted in our own database, so don't add Metronome, which the Stripe skill recommends for usage billing.
- Keep credits, plans and spending totals out of every cache. `vercel-react-best-practices` suggests an LRU cache for user data, which would let people spend credits they no longer have.
- AI Gateway budgets let the request that crosses the limit finish, so they only back up the spending cap in our own database.
- `vercel-react-best-practices` uses `swr`, `better-all` and `lru-cache` in examples. Don't add them just to follow a rule.
- Don't add `metric()` calls on your own, though `vercel-functions` says to. They need a paid Vercel add-on.
