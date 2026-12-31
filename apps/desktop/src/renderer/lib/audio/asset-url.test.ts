import { afterEach, describe, expect, it, vi } from "vitest";
import { assetUrl } from "./asset-url";

afterEach(() => vi.unstubAllGlobals());

describe("assetUrl", () => {
  it("asks for the files of the window that the page is in", () => {
    vi.stubGlobal("location", { search: "?assets=window-2" });
    expect(assetUrl("assets/audio/kick.wav")).toBe("composer-asset://window-2/assets/audio/kick.wav");
  });

  it("encodes assets/ path segments", () => {
    expect(assetUrl("assets/audio/kick.wav")).toBe(
      "composer-asset://local/assets/audio/kick.wav",
    );
  });

  it("passes through non-assets paths unchanged", () => {
    expect(assetUrl("https://example.com/audio.wav")).toBe("https://example.com/audio.wav");
    expect(assetUrl("/absolute/path.wav")).toBe("/absolute/path.wav");
    expect(assetUrl("other/audio.wav")).toBe("other/audio.wav");
  });

  it("encodes special characters in path segments", () => {
    expect(assetUrl("assets/audio/my file.wav")).toBe(
      "composer-asset://local/assets/audio/my%20file.wav",
    );
    expect(assetUrl("assets/audio/foo#bar.wav")).toBe(
      "composer-asset://local/assets/audio/foo%23bar.wav",
    );
    expect(assetUrl("assets/audio/café.wav")).toBe(
      "composer-asset://local/assets/audio/caf%C3%A9.wav",
    );
  });
});
