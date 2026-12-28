import { describe, expect, it } from "vitest";

import { connectionProblem, toMusicConnectionError } from "./connection-error";

const withCode = (code: string) => Object.assign(new Error("socket"), { code });

describe("connectionProblem", () => {
  it("tells a request that was never sent from one that was cut off", () => {
    const failed = (code: string) => new TypeError("fetch failed", { cause: withCode(code) });
    expect(connectionProblem(failed("ENOTFOUND"))).toBe("unreachable");
    expect(connectionProblem(failed("UND_ERR_SOCKET"))).toBe("cut-off");
  });

  it("finds the reason under several layers", () => {
    const terminated = new TypeError("terminated", { cause: withCode("ECONNRESET") });
    expect(connectionProblem(new Error("No answer", { cause: terminated }))).toBe("cut-off");
  });

  it("leaves other errors alone", () => {
    expect(connectionProblem(new Error("Rate limit reached"))).toBeNull();
    expect(connectionProblem(new TypeError("x is not a function"))).toBeNull();
    expect(connectionProblem("offline")).toBeNull();
  });
});

describe("toMusicConnectionError", () => {
  const cutOff = new TypeError("terminated", { cause: withCode("UND_ERR_SOCKET") });

  it("warns that lost music may be billed, unless failures are free", () => {
    expect(toMusicConnectionError(cutOff, "Google")?.message).toMatch(/may still be billed/);
    expect(toMusicConnectionError(cutOff, "Google", { failuresAreFree: true })?.message).toMatch(
      /credits are safe/,
    );
  });

  it("leaves other errors alone", () => {
    expect(toMusicConnectionError(new Error("Busy"), "Google")).toBeNull();
  });
});
