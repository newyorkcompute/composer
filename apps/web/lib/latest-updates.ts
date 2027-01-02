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
    version: "0.1.12",
    date: "2027-01-01",
    text: "Your voice or guitar with effects while you record, your own pictures as song covers, and shorter song endings.",
  },
  {
    version: "0.1.11",
    date: "2027-01-01",
    text: "One clip made from the best parts of several takes, and songs that end when their echoes fade.",
  },
  {
    version: "0.1.10",
    date: "2027-01-01",
    text: "A step sequencer and drum pads for your beats, exports of only the bars you pick, and a choice of where the sound comes out.",
  },
];
