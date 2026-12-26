import { describe, expect, it } from "vitest";

import {
  madeWith,
} from "./music-provider";

describe("what the user sees about a paid job", () => {
  it.each([
    ["lyria", { lengthMs: 180_000 }, "Google Lyria · about $0.10"],
    ["lyria", { requests: 2, inCredits: true }, "Google Lyria · 20 credits"],
    ["lyria", { requests: 2 }, "Google Lyria · about $0.20"],
    ["elevenlabs", { lengthMs: 180_000 }, "ElevenLabs · about $0.45"],
    ["elevenlabs", undefined, "ElevenLabs"],
  ] as const)("%s, %o", (providerId, job, text) => {
    expect(madeWith(providerId, job)).toBe(text);
  });
});
