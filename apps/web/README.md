# Composer's website

A Next.js app with the public site and accounts. `npm run dev:web` starts it. Without any settings, everything works but signing in, paying and joining an email list.

## Put it online

The site runs on [Vercel](https://vercel.com). Do these in order, so that nothing is public before you want it to be:

1. **Keep it private:** in the team's settings, set the default Deployment Protection for new projects to "All Deployments", with Vercel Authentication. Otherwise the first deployment is public.
2. **Import the repository**, with `apps/web` as the root directory. Vercel finds the rest by itself.
3. **Add the database** from the project's Storage tab, and connect it to Production only. It sets the names below.
4. **Run the migrations** in `packages/database/supabase/migrations`, in order, then deploy again.
5. **Add the domain.** It stays private too.
6. **Count visits**, if you want to, as [below](#count-visits).
7. **Open it to everyone:** if the privacy page changed, merge its new date and wait until it is deployed. Then turn Deployment Protection off. Vercel's free plan is only for non-commercial use.

From then on, every merge to `main` goes live. When a pull request has a new migration, run it before you merge, because the new code expects it. `vercel.json` turns off deployments for other branches, which would use up the daily limit.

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
2. **Email:** your own SMTP server, because Supabase's only writes to its own team. Then use [`code.html`](../../packages/database/supabase/templates/code.html) for both "Confirm sign up" and "Magic link", so people get a code and not a link. The sign-in page offers codes once `EMAIL_SIGN_IN` is `on` during the build. Until then it only has Google. Set the code to 8 digits and 600 seconds. Supabase only limits wrong codes per network address, so someone with many addresses could guess a shorter one.
3. **Google:** a client id and secret from Google Cloud.
4. **IP address forwarding:** on. Without it, the limit on sign-ins counts all visitors together, since they all come from our server.
5. **OAuth server:** on, with `/oauth/consent` as its path and dynamic registration off. Register one public client named Composer, with `composer://auth/callback` as its redirect address. The desktop app signs in with it. Put its client id in `COMPOSER_OAUTH_CLIENT_ID`.

## Sign in from the desktop app

`npm run dev` connects the desktop app to heycomposer.com. Set `COMPOSER_SERVER_URL` to use another address, or to `off` to hide accounts. Chat API keys in `.env.local` or `.env` pay before credits do, until you pick credits in the app. A build that you package has no accounts unless you set `COMPOSER_SERVER_URL`.

The app asks `/api/desktop/sign-in` for the rest, so changing a Supabase project needs no new build of the app.

On a Mac, only a packaged app can receive the `composer://` link that ends a sign-in. With `npm run dev`, you can press **Sign in**, but the browser opens your installed Composer at the end, which ignores the link. The development copy stays signed out.

## Free credits

Everyone gets free credits once, when they first sign in: 2,000 for the first 100 accounts, which is $20 of what the AI companies charge, and 150 for everyone after them.

- The first two numbers are `welcome_credits` and `welcome_accounts` in the `ai_limits` table. Set `welcome_accounts` to 0 to end the offer.
- The home page and the pricing page read both, and say 150 credits by itself soon after the last place goes.
- Only one account per network address gets the 2,000, so that one person with many mailboxes can't take them all. A second person on the same Wi-Fi gets 150. To give them more, use `add_credits`.
- `packages/database` remembers a fingerprint of their mailbox, also after they delete the account. Other ways to write the same address, such as `ana+1@`, count as the same person.
- Throwaway addresses can sign in and pay, but get nothing free. The list comes from `disposable-email-domains-js`, so update that package now and then.
- On Vercel, BotID checks each start of a sign-in, and each entry on an email list. It needs no setup. A page that calls `isBot()` has to be listed in `instrumentation-client.ts`, or everyone there counts as a bot.
- Nobody on the Free plan can use more than $10 of free credits a day, so that one person can't use up everyone's. The limit is `account_trial_daily_usd`. The pricing page says it too, in `Questions.tsx`. Paid credits don't count, and a paid plan has no such limit.
- What gets past all this is limited by the smaller spending cap for free credits, `trial_daily_usd` and `trial_monthly_usd`. It covers the welcome credits too, so raise it, and the cap for everyone, before you invite many people.

## Set up payments

Until the three Stripe settings below are there, the site offers only the free credits. With them, the pricing page shows Plus, Pro and the credit calculator, and people can buy. So check the prices in `lib/stripe/catalog.ts` first.

[Stripe](https://stripe.com) takes the payments. Use a sandbox until launch: it works the same, and no money moves.

1. Put `STRIPE_SECRET_KEY` in `apps/web/.env.local`. Vercel's Stripe integration sets the same name.
2. Run `node --env-file=apps/web/.env.local apps/web/scripts/set-up-stripe.ts <address of the site>`. It creates the plans, the page where people change or cancel them, and the webhook. Run it again after changing a price or a name in `lib/stripe/catalog.ts`.
3. Add the two settings it prints, `STRIPE_PORTAL_CONFIGURATION` and `STRIPE_WEBHOOK_SECRET`. Stripe shows the secret only once.
4. In Stripe's checkout settings, limit customers to one subscription. The site already stops a second one, and this is a backstop.
5. After Stripe approves the account for Managed Payments, set `STRIPE_MANAGED_PAYMENTS=on`. Stripe then sells in its own name and files sales tax. Until then, nothing collects tax.

On your own computer, Stripe can't reach the webhook. `stripe listen --forward-to localhost:3000/api/stripe/webhook` passes the events on, and prints a secret to use instead.

**Promo codes** are made in Stripe's dashboard, under Coupons. Give each creator or campaign its own code to see who brings in customers. People enter them when they start their first plan, not when they come back to one or buy credits. Limit how often a code can be redeemed, because the same person can make a second account.

## How payments become credits

- Everything starts from a webhook, in `lib/stripe/fulfil.ts`. Events can come late, twice or out of order, so each handler reads the current state from Stripe and can run again safely.
- A paid month replaces what was left of the month before. Bought credits stay until they are used.
- Moving to Pro starts a new month at once, and Stripe takes the unused part of Plus off the price. Moving to Plus waits for the end of the paid month.
- A refund or a dispute takes back the same share of the credits. If you win a dispute, add them again by hand with `add_credits`.

## Set up AI

People with a Composer account can use AI without a key of their own, and pay with credits. These routes answer the desktop app:

| Route | What it does |
| --- | --- |
| `POST /api/ai/chat` | One step of a chat, through [Vercel's AI Gateway](https://vercel.com/docs/ai-gateway) |
| `POST /api/ai/dictation` | Speech into text for the chat box, through the AI Gateway |
| `POST /api/ai/music` | A song, an edit or a new part from Google's Lyria, or a new song from ElevenLabs through the AI Gateway |
| `GET /api/ai/credits` | What is left to spend, and whether ElevenLabs takes it |

| Name | What it is |
| --- | --- |
| `AI_GATEWAY_API_KEY` | Pays for chat, dictation and ElevenLabs songs. A site on Vercel doesn't need it |
| `GEMINI_API_KEY` | Pays for Lyria, which the Gateway doesn't have |
| `ELEVENLABS_ON_CREDITS` | Set it to `on` to let credits pay for new ElevenLabs songs, at 15 credits a minute. Lyria stays the default. Remove it and deploy again to turn that off: the app then stops offering ElevenLabs by itself, without an update. People with their own ElevenLabs key keep it |
| `RESEND_API_KEY`, `SPENDING_ALERTS_TO` | Email you at 50%, 80% and 100% of a spending cap, through [Resend](https://resend.com). Without them, alerts are only in the logs |
| `SPENDING_ALERTS_FROM` | The sender of those emails. Without it, Resend only writes to the owner of the Resend account |
| `VERCEL_SUPPORT_LARGE_REQUEST_BODY` | Set it to `1`, so that people can send more than 4.5 MB of audio: a longer song for Lyria, or a dictation of over two minutes. It is in beta and needs a function with 4 GB of memory |

Every request sets credits aside first and is charged its real cost afterwards. The database decides whether it may run, and [its README](../../packages/database/README.md#credits-and-spending) says how to change the caps, stop all AI or block an account. As a second safety net, also set a budget at the AI Gateway and at Google. The Gateway's lets the request that crosses it finish.

Music and long answers take minutes, so those routes run for up to 800 seconds. Vercel allows that from its Pro plan on.

## Song pages

People can publish a finished song from the app. It gets a page at `/songs/<id>` with likes and comments, and its artist a page at `/<handle>`. Anyone signed in can also make that page at `/profile`, without a song. Until `SONGS` is `on` during the build, none of these pages exist. `SONG_PUBLISHERS` says who can publish: account ids with commas between them, or `everyone`. Without it, nobody can, and the app hides its Publish button from people who signed in and can’t.

Before you turn it on:

1. Run the migrations. They also make two buckets in Supabase Storage: the private `songs`, for MP3 files of up to 30 MB, and the public `profile-pictures`, for JPEG files of up to 1 MB.
2. Put the date in the privacy page. Its text about songs shows by itself.
3. Register a contact for copyright claims with the [U.S. Copyright Office](https://www.copyright.gov/dmca-directory/), before you set `SONG_PUBLISHERS` to `everyone`.
4. Set `RESEND_API_KEY` and `SPENDING_ALERTS_TO`, as [above](#set-up-ai), to get an email about each report.

- **Demo songs:** the home page links its six songs to their pages on heycomposer.com. On a site with its own database, change the ids and the artist in `components/demo-songs/songs.ts`.
- **Spam:** a decision model at the AI Gateway reads each comment, in `lib/songs/comment-check.ts`. It is not among the Gateway's free models. What looks like spam or abuse waits for the song's owner, and so does everything while the model can't be reached.
- **Reports** are in the `song_reports` table. To take a song down, set `hidden_at` on its row in `songs`. Then wait a minute and open its page twice: the first visit can still get the old page, without sound, and makes Next.js replace it. A page that was already open can still play the song for up to an hour. To take a comment down, delete its row in `song_comments`, then wait a minute, open the song’s page twice and check that the comment is gone.
- **Profiles:** people can upload a picture and a cover, or use their picture from Google, which the server copies. The browser shrinks uploads, the server draws them again as JPEG, which drops the place and camera saved in a photo, and a model at the AI Gateway looks at them before they go up, in `lib/songs/picture-check.ts`. While it can't be reached, no picture goes up. Reports are in `profile_reports`. To take a picture down, clear `picture` or `cover_picture` on the row in `profiles`, and delete the file with that name from `profile-pictures`. Then open the profile twice, as for a song. A copy of the picture can stay in caches for a while.
- **Covers:** a song has one of our covers, or a picture of the artist's own, sent by the app with the song or changed on its page. It is checked and kept like the pictures of profiles, in the same bucket. To take one down, clear `cover_picture` on the row in `songs`, which brings back one of ours, and delete the file with that name from `profile-pictures`. Then wait a minute and open the song twice.
- **Deleting an account** in Supabase leaves the files of its songs and pictures, and its plan at Stripe. So let people do it on their account page, which calls `deleteAccount()` in `lib/delete-account.ts` and removes those first.
- **ElevenLabs:** the site refuses songs made with it, because its terms allow no library of songs without a written agreement.

## Search engines

`/sitemap.xml` lists the public pages, posts and songs, and `/robots.txt` points to it. Add a new public page to `app/sitemap.ts`. Every page names its own address on heycomposer.com as the main one, so a move to another domain starts in `lib/site.ts`.

To see what Google finds, add the domain in [Search Console](https://search.google.com/search-console) and submit the sitemap there once.

## Count visits

[PostHog](https://posthog.com) shows how many people visit, where they come from and where they stop. Without its settings, the site counts nothing.

1. In PostHog, under Settings > Project > Web analytics, turn on **cookieless tracking**. Without it, PostHog accepts every event and then drops it.
2. Set these, for Production only, and deploy again. Vercel's PostHog integration uses the same names.

| Name | What it is |
| --- | --- |
| `NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN` | The project token, which starts with `phc_`. It can only add events, and is not a secret |
| `NEXT_PUBLIC_POSTHOG_HOST` | `https://eu.i.posthog.com` for a project in the EU. Without it, `https://us.i.posthog.com` |

| Event | When |
| --- | --- |
| `$pageview` | A page opens |
| `waitlist joined` | Someone sends the waitlist form, also if they were on it already. Stops while the site offers the download |
| `updates joined` | The same for the "Get updates" form, which takes its place |
| `credits joined` | The same for "Ask for more" on the pricing page, once the welcome credits are gone |
| `download clicked` | Someone clicks "Download for Mac" |
| `signed in` | With `method`, and `first_time` for a new account |
| `checkout started` | Someone goes to Stripe to pay, with the `product` |
| `checkout finished` | They come back after paying. Someone who closes the page first is missing, and so are renewals. Stripe has the full list |
| `$exception` | Something broke on the site or in the app. PostHog shows these under Error tracking |

The desktop app sends counts of its own, listed in `apps/desktop/src/main/reports.ts`.

- **Errors:** `instrumentation-client.ts` hears of those in the browser and `instrumentation.ts` of those on the server. `packages/cloud/src/error-report.ts` cuts private text out of both, and out of the app's. Code that catches an error itself has to report it too, as `lib/ai/refusal.ts` does.
- Events go through our server, in `lib/analytics.ts`, and not from the browser to PostHog. So all of one person's events come from the same address, which is how PostHog knows that they belong together.
- PostHog's own script would load over 100 KB on each page. Ours is a few lines.
- PostHog recognizes a visitor for one day, so totals of visitors for a week or a month are too high, and someone who joins the waitlist today and signs in next week counts as two people.
- Search engines, headless browsers that say so, and people whose browser asks not to be tracked, are not counted. Errors on the server are reported for everyone, but say nothing about who was visiting.
- The privacy page says that the counts are kept for about two years at most. That is the longest on PostHog's free and pay-as-you-go plans, so don't raise it on a larger one.
- Never send an account, an email address or a full web address. The privacy page promises that, so change it together with what you count.

### Vercel's own counts

[Vercel Web Analytics](https://vercel.com/docs/analytics) counts page views too, and knows the city. It is turned on in the Vercel project, under Analytics, and runs only on the production site.

- `lib/vercel-visit.ts` keeps the promises of the privacy page: it cuts everything after the path from the address, and leaves out people whose browser asks not to be tracked.
- Page views cost $0.03 per 1,000 on Vercel's Pro plan. Don't add custom events, which cost the same: PostHog has those.
- Its numbers differ from PostHog's. Go by PostHog for the email lists, sign-ins and payments.

## Download or waitlist

New people see either the download, with a small "Get updates" form, or the waitlist. They see the download once both of these are true. The pages follow within a few minutes, without a deployment:

- **A version of the app is published.** `lib/mac-download.ts` asks GitHub.
- **Supabase lets new people in.** `lib/new-users.ts` asks it.

To stop taking new people, turn off **Allow new users to sign up** in Supabase, under Authentication > Sign In / Providers. Supabase then refuses new accounts, on the site and from the app, and the sign-in page points to the waitlist. People who have an account keep signing in and still find the download on their account page. Turn it on again to open up. Anyone can still get the app from GitHub and use it with their own API keys.

The two lists are separate tables, `waitlist` and `updates_list`. The second also has the `computer` people say they use, so `select computer, count(*) from updates_list group by computer` shows what to build for next. People on the waitlist asked to hear when they can try Composer, and nothing else. The privacy page says so, and says when we delete the waitlist: check that before you bring it back.

## Who is signed in

- Pages and server actions call `currentAccount()` from `lib/account.ts`.
- API routes call `accountOfRequest(request)`. It accepts the website's cookie and the desktop app's token.
- Check it in every action and route. A page that hides a button protects nothing.
