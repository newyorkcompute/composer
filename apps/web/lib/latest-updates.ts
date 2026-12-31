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
    version: "0.1.6",
    date: "2026-12-31",
    text: "A New chat button that keeps your old chats, sample volume in the player, and a tidier top bar.",
  },
  {
    version: "0.1.5",
    date: "2026-12-31",
    text: "A mixer with every track side by side, and faders and pan knobs that you hear while you drag them.",
  },
  {
    version: "0.1.4",
    date: "2026-12-31",
    text: "Several songs open side by side, Claude Opus 5.6 for chat on credits, and new songs with ElevenLabs.",
  },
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
