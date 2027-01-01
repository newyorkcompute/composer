---
name: ui-audit
description: "Score Composer's accessibility, best practices and load speed with axe and Lighthouse, and fix what they find. Use when changing the interface, when `npm run audit:ui` fails in CI, or when asked for an accessibility or Lighthouse score."
---

# UI audit

```bash
npm run audit:ui
```

This packages the app, opens it on an empty profile, and walks it through the scenes in `apps/desktop/scripts/ui-audit/scenes.mjs`. It goes through them in dark and in light mode, split between one app per processor core, which takes a bit over a minute on four cores. CI runs it in dark mode on pull requests, with half of the scenes on each of two machines (`dark 1/2` and `dark 2/2`), and in both modes at night. On Linux without a display it starts `xvfb-run` itself. It sends no paid requests: the app’s own requests reach a stand-in that never answers, so a chat reply stays open until a scene stops it.

Each scene gets a contrast check of its text as drawn, a check of what else has to be visible (below), every axe rule and a Lighthouse snapshot of the window as it stands, so an open menu counts. The last row, `app-load`, times a real load in the app's own window. Reports and a screenshot per scene land in `apps/desktop/ui-audit-report`.

While you work on one surface, check only that. It takes seconds:

```bash
npx nx run desktop:package
node apps/desktop/scripts/ui-audit/run.mjs export-menu        # one scene, dark and light
node apps/desktop/scripts/ui-audit/run.mjs light chat devices # two scenes, light only
```

Name any scenes from `scenes.mjs`. The scenes before them still open, but aren't checked. Such a run doesn't time the load or look for accepted findings that no longer match. Pull requests don't look for those either. So run the whole audit once before you push.

## What fails

- Any axe or Lighthouse finding that `accepted.mjs` does not list.
- An entry in `accepted.mjs` that no longer matches anything.
- A load performance score under 90.
- A scene whose surface did not open.

SEO and agentic browsing are not scored. They ask for search metadata and `llms.txt`, which a desktop app has no use for.

## Reading the scores

- Scores are Lighthouse's own. Accepting a finding stops it from failing the run and never raises the score.
- Scenes with a selected audio clip score 96 or 97, because clip handles are smaller than 24px. `app-load` scores 81 for best practices, because of a Chromium notice about MIDI. `accepted.mjs` has the reasons.
- Load is timed without simulated network delay, since the app loads from disk. Compare runs from the same machine only.
- "Needs a person" counts what axe could not decide, mostly text over a drawn background. It does not fail the run.

- `color-contrast` findings that say "drawn text" come from `contrast.mjs`, which reads the text and what is behind it from screenshots. It covers what axe leaves undecided: names on clips and notes, piano keys, and anything dimmed. Text in a disabled control is exempt.

`visible-controls.mjs` covers what axe and Lighthouse don't look at:

- `popup-in-window`: a menu, popover or dialog goes past the edge of the window. The shared `MenuContent` and `PopoverContent` limit their height to `--available-height`, so use those.
- `field-edge`: a text field or select blends into what is around it. Use `--color-border-field`, which `Input`, `Textarea` and `SelectField` have.
- `focus-visible`: a control looks the same with keyboard focus. The usual cause is a rule of ours that sets `box-shadow` or `outline`, which is also how the ring is drawn, or a selected state that looks like the ring. Each kind of control is tried once per run, in the first scene that shows it.

## Fixing a finding

1. Open `<scene>.html` in the report folder. It names the element and links to the rule.
2. Fix the element, following `better-accessibility`. Change the markup before adding ARIA.
3. To enlarge a click target without changing how it looks, give it a clear border with `background-clip: padding-box` and a matching negative margin, as `.editor-track-ms-btn` does.
4. The current look is approved. If a fix would visibly change it, such as a contrast fix, show before and after first.
5. Accept a finding only when fixing it would make the app worse, and write down why.

## Adding a scene

Add one when you add a panel, menu or dialog. Give it an `open` step, a `shows` selector that proves it opened, and a `close` step if it would cover the next scene. Scenes run in order in one window and build on each other. Find controls by role and name, as a screen reader does.

## Not covered

- Contrast of shapes without text: waveforms, meters, slider tracks, grid lines, and how strong a focus ring is.
- Chat replies, generation progress and the composition plan editor, because they need a paid request.
- Tab order, where focus goes after an action, and what a screen reader says. Check those by hand with `better-accessibility`.
- The window at 150% interface size or at its smallest. Look at both when you change a panel's layout.
