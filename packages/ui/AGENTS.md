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

# Colors

These rules cover the desktop app and the website too.

- Every color is a token in `:root` of `packages/ui/src/theme.css`, written in `oklch()` and inside sRGB, so no screen shifts its hue. `palette.test.ts` checks that. Lint rejects hex and other raw colors elsewhere.
- Dark and light share every rule. The `prefers-color-scheme: light` block in `theme.css` changes only role tokens, so give a new role token a light value too, and check both.
- Track colors are bright fills in both modes. For text in a track color use `--track-ink`, and for lines and meters `--track-line`, which are darker in light mode.
- Rules use tokens named for their role, such as `--color-text-secondary`. Lint rejects ramp steps such as `--neutral-500` there. If a role has no token, add one.
- Track colors stay in one lightness band so dark text reads on them. `palette.test.ts` checks that, and that `PALETTE`, the hex copy saved in projects, matches. Songs keep the hex they were saved with, so a changed value does not reach them.
- `npm run audit:ui` measures the contrast of text as drawn, in dark and light, at WCAG AA. For anything it can't see, follow the `better-colors` skill.

# Motion

The `emil-design-eng` skill decides what moves and how, and `improve-animations` checks or fixes motion that is already there. In this repo:

- Take the curve and length from `--ease-out`, `--ease-drawer` and the `--motion-*` tokens in `theme.css`.
- Selecting, moving through a list and anything done with a key change at once. People do them hundreds of times a day. Sending a chat message is the one exception.
- Tailwind's `scale-*`, `translate-*` and `rotate-*` set the CSS properties of those names, so a transition on `transform` alone doesn't animate them. Name them, as in `transition-[scale,opacity]`.
- Small editor buttons get their press from `.editor-pressable`. `Button` has its own.
- Something that closes takes less time than it took to open.
- With reduced motion, `tailwind.css` keeps fades and color changes and drops movement everywhere, so a component needs no `motion-reduce:` class.
- Emil's skills also name some of Emil's that aren't here. Instead of `choreograph` use `better-motion`, of `gestures` `apple-design`, of `prototype` `variant`, of `break-ui` `break`, and of `pick-ui-library` the sections below.
- `fix-layout-shift` says to install Playwright and keep its script in the project. Keep both, and its videos, outside the repo.

# UI SDK

Before using `ui-sdk`, follow the `ui-sdk` skill and read `node_modules/@ui-sdk/react/docs/llms.txt`. To build a new component, also search `core.md` in that folder by heading, and read `rendering.md`.

Before you write a control, or a `role` other than `group`, `status`, `alert` or `region`, look for it in `src/components` and then in the skill's table. Controls made by hand here looked right but missed arrow keys, focus or a name. The exceptions are parts drawn or dragged on the timeline.

# shadcn

The `shadcn` skill covers adding, updating and composing the components in `packages/ui/src/components`. Where it disagrees with this file, the `ui-sdk` skill or lint, those win. In this repo:

- Add `-c apps/desktop` to every `shadcn` command. From the root the CLI stops with "Couldn't find tsconfig.json".
- The base is `ui-sdk`, not Base UI or Radix. Follow the skill's `rules/ui-sdk.md`, and check props in the installed docs named above, since ui-sdk.dev may describe a newer version.
- Our components have local changes. Preview with `add <name> --dry-run` and `--diff`, and don't use `--overwrite`.
- After an `add`, check that `@ui-sdk/core` and `@ui-sdk/react` are still pinned to the same exact version, and that `packages/ui/src/tailwind.css` gained no colors. Move any to `theme.css`, following the rules above.
- `SKILL.md` has one local change: its `info` command targets `apps/desktop` and falls back to `components.json`, because a failed command stops the skill from loading. Put it back after updating the skill.
