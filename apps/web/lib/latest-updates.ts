interface Update {
  version: string;
  /** Year, month and day. */
  date: string;
  /** What is new, in one sentence. */
  text: string;
}

/** The last few published versions, newest first. docs/releasing.md says when to add one. */
export const LATEST_UPDATES: Update[] = [
  {
    version: "0.1.3",
    date: "2026-12-30",
    text: "A smoother chat, another take of any new part in one click, and plugin knobs that move with the song.",
  },
  {
    version: "0.1.2",
    date: "2026-12-30",
    text: "The first version of Composer you can download.",
  },
];
