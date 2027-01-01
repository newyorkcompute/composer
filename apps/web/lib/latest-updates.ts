interface Update {
  version: string;
  /** Year, month and day. */
  date: string;
  /** What is new, in one sentence. */
  text: string;
}

/** The last three published versions, newest first. docs/releasing.md says when to add one. */
export const LATEST_UPDATES: Update[] = [
  {
    version: "0.1.10",
    date: "2027-01-01",
    text: "A step sequencer and drum pads for your beats, exports of only the bars you pick, and a choice of where the sound comes out.",
  },
  {
    version: "0.1.9",
    date: "2027-01-01",
    text: "Six recorded drum kits, parts from Mureka that fit your song, and a chat you can correct while it works.",
  },
  {
    version: "0.1.8",
    date: "2027-01-01",
    text: "Effects built from your description, a melody hummed into the chat, and a page for every song you publish.",
  },
];
