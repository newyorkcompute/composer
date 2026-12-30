import { describe, expect, it } from "vitest";

import { describeError, isOurError } from "./error-report";
import { errorText } from "./error-text";

const PAGE_STACK = `    at saveSong (file:///Users/ana/My%20Apps/Composer.app/Contents/Resources/app.asar/.vite/renderer/main_window/assets/index-a1.js:12:34)
    at https://example.test/other.js:1:2`;

function report(message: string, stack = "", name = "Error") {
  return describeError(errorText({ name, message, stack: `${name}: ${message}\n${stack}` }), "browser");
}

const messageOf = (message: string) => report(message).$exception_list[0].value;

describe("what an error report says", () => {
  it.each([
    ["Cannot read properties of undefined (reading 'Ana’s song')", "Cannot read properties of undefined (reading […]"],
    ["ENOENT: no such file or directory, open '/Users/ana/Our Song/kick.wav'", "ENOENT: no such file or directory, open […]"],
    ["Could not read /Users/ana/Our Song/kick.wav", "Could not read […]"],
    ["Could not read C:\\Users\\ana\\Our Song", "Could not read […]"],
    ["Could not read ~/Our Song", "Could not read […]"],
    ["Failed to fetch https://example.test/our-song?key=secret", "Failed to fetch […]"],
    ["No account for ana@example.test here", "No account for […]"],
    ["Unexpected token 'D', \"Dear Ana, I\"... is not valid JSON", "Unexpected token […]"],
    ["“Our Song” could not be downloaded", "[…]"],
    ['Invalid value {"lyrics":"Dear Ana"}', "Invalid value […]"],
    ["Broken\nDear Ana", "Broken"],
    ["Error invoking remote method 'project:save': Error: EACCES: permission denied, open '/Users/ana'", "Error: EACCES: permission denied, open […]"],
    ["The song can't be encoded as mp3.", "The song can't be encoded as mp3."],
  ])("%s", (message, expected) => {
    expect(messageOf(message)).toBe(expected);
  });

  it("names our own code without the folders before it, and hides other places", () => {
    const [{ type, stacktrace }] = report("Broken", PAGE_STACK, "TypeError").$exception_list;
    expect(type).toBe("TypeError");
    // PostHog wants the place that failed last.
    expect(stacktrace?.frames).toEqual([
      { platform: "web:javascript", filename: "other", function: "?", lineno: 1, colno: 2, in_app: false },
      {
        platform: "web:javascript",
        filename: ".vite/renderer/main_window/assets/index-a1.js",
        function: "saveSong",
        lineno: 12,
        colno: 34,
        in_app: true,
      },
    ]);
  });

  it("doesn't take lines of the message for places in code", () => {
    const text = JSON.stringify(report("Broken\n    at Ana (Our Song:1:2)", PAGE_STACK));
    expect(text).not.toMatch(/Ana|Our Song/);
  });

  it("doesn't take the end of a very long message for a place in code either", () => {
    const text = JSON.stringify(report(`Broken${" ".repeat(10_000)}\n    at Ana (Our Song:1:2)`, PAGE_STACK));
    expect(text).not.toMatch(/Ana|Our Song/);
  });

  it("keeps a place in code that has the message in its address", () => {
    const stack = "saveSong@https://example.test/_next/static/page.js:12:34";
    expect(isOurError(describeError(errorText({ name: "Error", message: "_next", stack }), "browser"))).toBe(true);
  });

  it("includes the causes, cleaned in the same way", () => {
    const cause = new Error("open '/Users/ana/Our Song'");
    const reported = describeError(new Error("Could not save", { cause }), "node");
    expect(reported.$exception_list.map(({ value }) => value)).toEqual(["Could not save", "open […]"]);
    expect(JSON.stringify(reported)).not.toMatch(/ana|Our Song|error-report\.test/);
  });

  it("survives an error that causes itself", () => {
    const error = new Error("Round");
    error.cause = error;
    expect(describeError(error, "node").$exception_list).toHaveLength(1);
  });

  it("knows whether our own code was running", () => {
    expect(isOurError(report("Broken", PAGE_STACK))).toBe(true);
    expect(isOurError(report("Broken", "    at chrome-extension://abc/inject.js:1:2"))).toBe(false);
    expect(isOurError(report("Broken", "    at chrome-extension://abc/_next/static/main.js:1:2"))).toBe(false);
  });
});
