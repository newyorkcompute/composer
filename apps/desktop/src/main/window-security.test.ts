import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("window security", () => {
  it.each([
    "contextIsolation: true",
    "nodeIntegration: false",
    "sandbox: true",
    "webSecurity: true",
  ])("opens the window with %s", (setting) => {
    expect(source("./create-browser-window.ts")).toContain(setting);
  });

  it("has a content security policy that still lets Tone.js start its timing worker", () => {
    const html = source("../renderer/index.html");
    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("worker-src 'self' blob:");
    for (const closed of ["object-src", "frame-src", "base-uri", "form-action"]) {
      expect(html).toContain(`${closed} 'none'`);
    }
  });
});
