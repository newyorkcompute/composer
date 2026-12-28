import { describe, expect, it } from "vitest";
import { transportClock } from "./transport-readout";

describe("transportClock", () => {
  it("counts whole seconds from the start of the song", () => {
    expect([0, 1.99, 2, 119.9].map((beat) => transportClock(beat, 120))).toEqual([
      "00:00",
      "00:00",
      "00:01",
      "00:59",
    ]);
  });

  it("rolls over into minutes", () => {
    expect(transportClock(120, 120)).toBe("01:00");
    expect(transportClock(1500, 120)).toBe("12:30");
  });

  it("follows the tempo", () => {
    expect(transportClock(16, 128)).toBe("00:07");
    expect(transportClock(16, 60)).toBe("00:16");
  });

  it("shows the second that a beat sits on when rounding leaves it just below", () => {
    expect(transportClock(13.9999999, 120)).toBe("00:07");
  });

  it("stays at zero before the song starts", () => {
    expect(transportClock(-4, 120)).toBe("00:00");
  });
});
