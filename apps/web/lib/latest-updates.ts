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
    version: "0.1.14",
    date: "2027-01-02",
    text: "Dictated messages that go out with one press of Send, and a small wave while the chat thinks and works.",
  },
  {
    version: "0.1.13",
    date: "2027-01-02",
    text: "A Publish button that ends with a link to share, one chat per song, and new parts for songs of up to five minutes.",
  },
  {
    version: "0.1.12",
    date: "2027-01-01",
    text: "Your voice or guitar with effects while you record, your own pictures as song covers, and shorter song endings.",
  },
];
