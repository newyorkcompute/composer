/**
 * Findings we accept, each with its reason. Anything else fails the audit, and so
 * does an entry that no longer matches, so this list only holds live cases.
 * Accepting a finding does not raise the Lighthouse score, which stays the real one.
 */

/** Matched by axe rule and element. `color-contrast` also covers contrast.mjs. */
export const ACCEPTED_ELEMENTS = [
  {
    rule: "target-size",
    within: ".editor-clip-edge-handle, .editor-clip-trim-handle, .editor-clip-fade-handle",
    reason:
      "Clip handles sit on the exact beat they edit. WCAG 2.5.8 allows a smaller target when the size is essential. At 24px they would cover each other and the part of a short clip you grab to move it. Each one also takes arrow keys.",
  },
  {
    rule: "label-content-name-mismatch",
    within: '[role="treeitem"][aria-expanded="true"]',
    reason:
      "An open folder holds its samples, as ARIA describes for a tree. axe reads their names as part of the folder's own text, but the folder is named only after itself.",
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

export const ACCEPTED = [...ACCEPTED_ELEMENTS, ...ACCEPTED_AUDITS];
