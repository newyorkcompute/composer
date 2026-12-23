/**
 * Findings we accept, each with its reason. Anything else fails the audit, and so
 * does an entry that no longer matches, so this list only holds live cases.
 * Accepting a finding does not raise the Lighthouse score, which stays the real one.
 */

const AWAITING_LOOK =
  "The fix changes the approved look, so it waits for a before and after to be approved.";

/** Matched by axe rule and element. `color-contrast` also covers contrast.mjs. */
export const ACCEPTED_ELEMENTS = [
  {
    rule: "target-size",
    within: ".editor-clip-edge-handle, .editor-clip-trim-handle, .editor-clip-fade-handle",
    reason:
      "Clip handles sit on the exact beat they edit. WCAG 2.5.8 allows a smaller target when the size is essential. At 24px they would cover each other and the part of a short clip you grab to move it. Each one also takes arrow keys.",
  },
  {
    rule: "color-contrast",
    within: ".editor-piano-key-label",
    reason: `Gray octave names on the white piano keys. ${AWAITING_LOOK}`,
  },
  {
    rule: "color-contrast",
    within: ".editor-note-label",
    reason: `Dark names on soft notes, which are drawn darker. ${AWAITING_LOOK}`,
  },
  {
    rule: "color-contrast",
    within: ":is(.is-inaudible, .has-automation-lane) .editor-clip-label-text",
    reason: `Dark names on clips dimmed by mute or by an open automation lane. ${AWAITING_LOOK}`,
  },
  {
    rule: "color-contrast",
    within: ".editor-track-header.is-inaudible *",
    reason: `Controls of a muted track are dimmed but still work. ${AWAITING_LOOK}`,
  },
];

/** Matched by Lighthouse audit, when every item it lists contains the text. */
export const ACCEPTED_AUDITS = [
  {
    audit: "deprecations",
    everyItemMentions: "Web MIDI",
    reason:
      "Chromium shows this notice to every page that uses MIDI keyboards without system messages. Composer already asks for the permission it announces.",
  },
];
