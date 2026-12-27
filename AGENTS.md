# Composer

An AI desktop DAW: Electron, React, and Tone.js. The app is in `apps/desktop`, the song format with its editing rules is in `packages/song`, the code that listens to audio is in `packages/listen`, the first part of the AI music code is in `packages/ai-music`, what the chat tells a model is in `packages/assistant`, how the app talks to our server is in `packages/cloud`, the knobs, faders, buttons, menus, dialogs and colors are in `packages/ui`, the sound of our own effects is in `packages/effects`, and the native audio engine is in `packages/engine`. Composer's website is in `apps/web`. The aim is a "Cursor for music": drag in audio, loop it, generate with AI, and keep refining.

- Audio comes first. Don't expand the MIDI features unless asked.
- Prefer a simple, smooth experience over more options.

# Commits and branches

- Follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `<type>[optional scope]: <description>`. Mark breaking changes with `!` or a `BREAKING CHANGE:` footer.
- Never push to `main`. Work on a feature branch and open a pull request.
- Several PRs can be open at once, each on its own branch.

# Pull requests

GitHub does not enforce any of this, so check it yourself.

- Before opening a PR, review the branch with `.agents/skills/thermo-nuclear-code-quality-review/SKILL.md`. Read the file directly: agents can't start that skill by name.
- When you work for the maintainer, `siddharthkul`, merge your own PR once CI is green and its comments are resolved. They have agreed to this for every PR, so don't ask each time. When you work for anyone else, leave the merge to the maintainer.
- Before merging, wait for CI (all three `verify` jobs) and Cursor Bugbot to finish. `verify` does not run on PRs that only change docs or skills. If Bugbot says that it couldn't run because of a usage limit, merge without its review.
- Triage every Bugbot finding. Fix valid ones on the branch, and say briefly why any other is invalid. A `COMMENTED` or `NEUTRAL` Bugbot result is not approval.

# Commands

Run tasks from the repo root with `npm run <task>`: `dev`, `dev:web`, `test`, `typecheck`, `lint`, `knip`, `doctor:changed`. Checks run in stages, to save CI minutes:

- **Commit:** lint on the staged files.
- **Push:** `typecheck`, `knip`, `doctor:changed`, which blocks new React Doctor warnings, and `test:changed`, which runs the tests related to your changes. Checks that passed on the same files are not run again.
- **Pull request:** lint, the push checks, all unit tests and the song tests. This is what a merge waits for, because hooks can be skipped.
- **Nightly on `main`, if it changed:** everything, plus `test:coverage`, which fails below the limits in each project's `vitest.config.ts`, `audit:ui`, `audit:web` and `test:random`. Merges to `main` don't start a run of their own.

`npm run knip` finds unused code. CI fails on unused files and on unused or unlisted dependencies. Unused exports only warn for now. Before deleting a finding, check that nothing loads it by name; if something does, tell Knip about it in `knip.jsonc`.

# Verification

For a change the user can see or hear, run the app with the `verify-composer` skill, which also starts it in a cloud container, and attach screenshots or a short video to the PR. `gh api` can't upload images. Then give them to the user with your reply instead, and don't commit them. Tests and CI are enough for changes with no visible behavior.

After a change to playback, export, import or project files, run `npm run test:songs`. It makes songs in the packaged app through its real controls, then checks the exported audio and that nothing is lost on reopening. The unit tests use a fake audio engine and can't hear a difference.

After an interface change, run `npm run audit:ui`. Pull requests don't run it, so a problem you miss shows up only that night. It scores accessibility and load speed with axe and Lighthouse and fails on new findings. The `ui-audit` skill explains the results. Add a scene for each new panel, menu or dialog.

Every night `npm run test:random` uses the packaged app at random for four minutes with [Bombadil](https://github.com/antithesishq/bombadil), and checks what must always hold, such as that Undo and Redo bring back the same song. The rules and actions are in `apps/desktop/scripts/random-test/composer.spec.ts`.

- When it fails, download the `random-test-report` artifact and run `npm run build && node apps/desktop/scripts/random-test/run.mjs <path to a .trace file>` to repeat that run. Repeating works best on the same kind of computer, and can still go another way.
- Find out whether the app or the rule is wrong. Don't remove a rule or an action to make it pass.
- Keep the chat, AI services, sign-in and file dialogs out of the actions.

Gemini, Lyria, ElevenLabs, and OpenAI requests cost money. Ask before making real ones.

# Song package

`packages/song` holds the project file format, the `Project` type and the rules for editing a song. Import it as `@composer/song`, or one file as `@composer/song/<file>`.

- It has to run in a browser, in Node and beside a native audio engine, so it has no React, Tone, DOM, Node or Electron code, and `zod` is its only dependency. Its type check has no types for those, so using them fails.
- Pixels, pointers and CSS belong to the app. Split a function that mixes them with song rules.
- The app imports the package, never the other way around. Lint checks that.

# Listening package

`packages/listen` finds the tempo, key, chords, notes, hits and loudness of audio. It follows the same rules as the song package, and may use `@composer/song`.

- Functions take samples and give back results. Decoding files, caching and starting workers belong to the app.
- In the app, import one file, as `@composer/listen/<file>`. The pitch model is large, and the index includes it.
- Keep the credits next to the pitch model and the chord weights, and in the About window. Their licenses require it.

# AI music package

`packages/ai-music` calls the services that make music, Google's Lyria and ElevenLabs. It follows the same rules as the song package, and may use `@composer/song` and Node.

- Its tests pass a stand-in `fetch`. Never let one reach a paid service.
- `errors`, `lyria-limits` and `elevenlabs-stem-limits` are also used in the window, so keep Node out of them.
- A paid request to ElevenLabs is only repeated after a 429, because any other failure may have been charged.
- The rest is still in the app: asking before a paid upload in `src/main/music-service.ts`, and picking a service, previews and takes.

# Assistant package

`packages/assistant` holds the chat's instructions, tools, models and prices. It follows the same rules as the AI music package, and makes no requests itself.

- The desktop app and the website's server both build their requests with `buildChatStep`, so change the chat here and not in one of them.
- A tool needs its inputs in `agent-tools.ts` and the code that runs it in `renderer/lib/agent` of the app.

# Cloud package

`packages/cloud` is what the desktop app and our server say to each other when someone pays with credits. The server's side is in `apps/web/lib/ai`.

- People don't update the app at the same moment as we deploy the server. New fields in a request have to be optional, and nothing in a reply can go away.
- The server only takes jobs that Composer has, such as "extend this song". Never let it pass on a prompt or a request as it came, because our keys pay for it.

# Database package

`packages/database` holds the tables behind accounts, subscriptions, credits and AI spending, as Supabase migrations. Its README has the rules for who may read and write what.

- Tests run the real SQL in memory. Never point one at a hosted database.
- Don't edit a migration that is on `main`. Add another.
- The server reserves credits with `reserve_ai_request` before every paid AI request, and settles it with `finish_ai_request`. That is also where the spending cap is enforced.

# Interface package

`packages/ui` holds the controls that the desktop app and the website share, with the color tokens in `theme.css`. Its README shows how to use them. There are two kinds:

- `Knob`, `Fader`, `LevelMeter`, `Plot` and `PlotPoint` come from `@composer/ui`. Their styles are plain CSS in `controls.css`, not Tailwind classes, so they also work in apps without Tailwind.
- Buttons, form fields, menus, dialogs and the other standard shadcn controls are in `src/components`. They need Tailwind and `tailwind.css`. Import one file, as `@composer/ui/components/button`, so that the index stays free of Tailwind.

For both:

- It knows nothing of the app or the song format. Pass it plain values and functions, as `DeviceKnob` does.
- A control with one of the editor's own looks is a wrapper in the app's `components/ui`, in `editor-chrome.tsx` or, for menus and popovers, `editor-overlays.tsx`. It is not a prop here.
- They have to work in Next.js too. Start a file that uses state, effects or ui-sdk parts with `"use client"`. `button.tsx` leaves it out so that server components can call `buttonVariants`.
- The `xl` sizes are for touch on the website.
- Controls that only the app uses, such as the chat's, are still in `apps/desktop/src/renderer/components/ui`.

# Effects package

`packages/effects` holds the sound of the distortion, saturator, bitcrusher, chorus, flanger, phaser, tremolo, limiter and gate in C++, written once for today's engine and a native one. Its README explains how to build it and add an effect.

- After changing the C++, run `npx nx run effects:build-wasm` and commit `effects.wasm`. A test fails if they don't match.
- Use only float arithmetic and square roots, no library functions, and keep `-ffp-contract=off`. Otherwise the two engines sound different.

# Engine package

`packages/engine` is a C++ audio engine that runs in a process of its own. Its README explains how it works and what it can play. It is off by default. While it is on, exports go through it too.

- The interface reaches both engines only through `audioEngine` in `lib/audio/audio-engine.ts`.
- `Engine::render` runs on the audio thread, so nothing it calls may allocate, free, lock or wait.
- Both engines have to sound the same. A change to how one plays clips, volume, pan or the limiter belongs in the other too.
- Set `COMPOSER_ENGINE_OUTPUT=muted` to run the app with the engine but without its sound.

# Colors

- Every color is a token in `:root` of `packages/ui/src/theme.css`, written in `oklch()` and inside sRGB, so no screen shifts its hue. `palette.test.ts` checks that. Lint rejects hex and other raw colors elsewhere.
- Dark and light share every rule. The `prefers-color-scheme: light` block in `theme.css` changes only role tokens, so give a new role token a light value too, and check both.
- Track colors are bright fills in both modes. For text in a track color use `--track-ink`, and for lines and meters `--track-line`, which are darker in light mode.
- Rules use tokens named for their role, such as `--color-text-secondary`. Lint rejects ramp steps such as `--neutral-500` there. If a role has no token, add one.
- Track colors stay in one lightness band so dark text reads on them. `palette.test.ts` checks that, and that `PALETTE`, the hex copy saved in projects, matches. Songs keep the hex they were saved with, so a changed value does not reach them.
- `npm run audit:ui` measures the contrast of text as drawn, in dark and light, at WCAG AA. For anything it can't see, follow the `better-colors` skill.

# Website

`apps/web` is a Next.js app: the public site, and later accounts, billing and the AI service. `npm run dev:web` starts it, and `npx nx run web:build` builds it.

- This version of Next.js is newer than what most models know. Search `node_modules/next/dist/docs/llms.txt` for the topic and read that page before writing code.
- Cache Components are on. Read cookies, headers and the database inside `<Suspense>`, or the build fails.
- Colors and fonts come from `packages/ui/src/theme.css`, so the site and the app look alike. `app/globals.css` gets them, with their Tailwind names, from `@composer/ui/tailwind.css`. Don't import the desktop app's `globals.css`, which turns off page scrolling.
- The page has to work without API keys or a database, so that anyone can run and build it.
- Settings can be missing during a build. Before code that checks one to decide what a page shows, `await connection()`, or the build keeps the answer for everyone.
- After changing a page, run `npm run audit:web`, and add new public pages to `apps/web/scripts/audit.mjs`. Aim for 100 in every Lighthouse score. The check allows 95 for performance, because that depends on the computer.
- Keep public pages static. Read the address with `useSearchParams` in a small `<Suspense>`, as the sign-in form does, and not with `searchParams` in the page.
- Load fonts with `next/font`, which keeps text from moving when the font arrives.
- `apps/web/README.md` says how accounts are set up, and how to know who is signed in.

# Agent delegation

In Cursor, delegate small, well-scoped implementation tasks to the `composer-2.5` model. Planning, architecture decisions, and final synthesis stay with the parent session's model. Do not hardcode a frontier-model slug.

# Skills

Skills live in `.agents/skills/<name>/SKILL.md` and subagents in `.agents/agents/<name>.md`. Add new ones there only. `.cursor/skills`, `.cursor/agents`, and `.claude/skills` are symlinks to those folders, so keep them committed.

Agents that make the same mistake in several threads need a better tool or a clearer line here. `evals/` replays such mistakes. Its README explains how to add one, and how to compare runs before and after a change to this file or a skill.

# Stripe, Supabase, Vercel and Next.js

These companies' own skills cover the web service: `stripe-best-practices`, `supabase`, `supabase-postgres-best-practices`, `vercel-cli`, `vercel-functions`, `vercel-firewall`, `ai-gateway`, `vercel-react-best-practices` and `next-dev-loop`. For how to write Next.js code, read the docs that ship with it in `node_modules/next/dist/docs/`. Where a skill disagrees with this file, this file wins. In this repo:

- Credits and usage are counted in our own database, so don't add Metronome, which the Stripe skill recommends for usage billing.
- Keep credits, plans and spending totals out of every cache. `vercel-react-best-practices` suggests an LRU cache for user data, which would let people spend credits they no longer have.
- AI Gateway budgets let the request that crosses the limit finish, so they only back up the spending cap in our own database.
- `vercel-react-best-practices` uses `swr`, `better-all` and `lru-cache` in examples. Don't add them just to follow a rule.
- Don't add `metric()` calls on your own, though `vercel-functions` says to. They need a paid Vercel add-on.
- Ask the user before a production deploy, a paid upgrade, or a change to live Stripe or Supabase data.
- Don't put secrets in a command, as some `vercel env add --value` examples do. Read them from a file or stdin.

# UI SDK

Before using `ui-sdk`, follow the `ui-sdk` skill and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `core.md` in that folder by heading, and read `rendering.md`.

# shadcn

The `shadcn` skill covers adding, updating and composing the components in `packages/ui/src/components`. Where it disagrees with this file, the `ui-sdk` skill or lint, those win. In this repo:

- Add `-c apps/desktop` to every `shadcn` command. From the root the CLI stops with "Couldn't find tsconfig.json".
- The base is `ui-sdk`, not Base UI or Radix. Follow the skill's `rules/ui-sdk.md`, and check props in the installed docs named above, since ui-sdk.dev may describe a newer version.
- Our components have local changes. Preview with `add <name> --dry-run` and `--diff`, and don't use `--overwrite`.
- After an `add`, check that `@ui-sdk/core` and `@ui-sdk/react` are still pinned to the same exact version, and that `packages/ui/src/tailwind.css` gained no colors. Move any to `theme.css`, following the rules above.
- `SKILL.md` has one local change: its `info` command targets `apps/desktop` and falls back to `components.json`, because a failed command stops the skill from loading. Put it back after updating the skill.
