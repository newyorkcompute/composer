/** The parts of Composer whose use is counted. The website's privacy page lists them. */
export const FEATURES = [
  "instrument plugin",
  "effect plugin",
  "sample",
  "splice",
  "dictation",
  "audio recording",
  "midi recording",
] as const;

export type Feature = (typeof FEATURES)[number];
