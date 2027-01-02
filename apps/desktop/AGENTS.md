# Desktop app

The window is in `src/renderer`, Electron's main process in `src/main`, and what both use in `src/shared`. Much of the app works through a package whose rules reach into this folder. Read that package's file before you change:

- **Clips, volume, pan, the limiter or anything else that plays or exports sound:** [`packages/engine`](../../packages/engine/AGENTS.md). Both engines have to sound the same.
- **The rules for editing a song, or the project file:** [`packages/song`](../../packages/song/AGENTS.md)
- **Finding the tempo, key, chords or notes:** [`packages/listen`](../../packages/listen/AGENTS.md)
- **Making music with AI:** [`packages/ai-music`](../../packages/ai-music/AGENTS.md)
- **The chat and its tools:** [`packages/assistant`](../../packages/assistant/AGENTS.md)
- **Paying with credits:** [`packages/cloud`](../../packages/cloud/AGENTS.md)
- **Controls, colors, `ui-sdk` or shadcn:** [`packages/ui`](../../packages/ui/AGENTS.md)

# Composer and Composer Dev

`npm run dev` and `npm run build` make Composer Dev, with an amber icon. Only `npm run package:mac` makes the real Composer. Each has its own settings and API keys, but both save songs in `Music/Composer` unless someone picks another folder. `src/app-metadata.ts` sets the names. Never change the real one's, because its settings and keys are stored under it.

# Test copies on someone's Mac

Every copy that starts takes the keyboard from the person using the Mac. Start one with the `verify-composer` skill or `withComposer` in `scripts/composer-app/app.mjs`, keep it open for all your checks instead of starting it again, and close it at the end. If you have to start one yourself, such as a release build, give it its own `--user-data-dir` and never its own `HOME`: without the person's keychain, macOS shows “Keychain Not Found” over their work again and again. Before a release build starts, save `{"enabled":false,"done":[],"lastOpened":""}` as `reports.json` in that folder, or the test counts as a new user.

# Crash reports and usage counts

`src/main/reports.ts` sends both to PostHog, unless the person turned them off in Settings. Only builds from `npm run package:mac` report, so that tests and development don't count.

- Never send a name, a path, or anything that someone wrote. The website's privacy page lists all that the app counts, so change both together.
- To see what is sent, start the development app with `COMPOSER_POSTHOG_URL` set to a server of your own.

# Random test

Every night `npm run test:random` uses the packaged app at random for four minutes with [Bombadil](https://github.com/antithesishq/bombadil), and checks what must always hold, such as that Undo and Redo bring back the same song, that playback moves on, and that the copy for after a crash is the song. The rules and actions are in `apps/desktop/scripts/random-test/composer.spec.ts`.

- `weekly-random-test.yml` does the same for 30 minutes every Sunday, for what takes longer to show up. `RANDOM_TEST_SECONDS` sets the length.
- When it fails, download the `random-test-report` artifact and run `npm run build && node apps/desktop/scripts/random-test/run.mjs <path to a .trace file>` to repeat that run. Repeating works best on the same kind of computer, and can still go another way.
- Find out whether the app or the rule is wrong. Don't remove a rule or an action to make it pass.
- Keep the chat, AI services, sign-in and file dialogs out of the actions.
