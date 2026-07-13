import { describe, expect, it } from "vitest";
import {
  AUDIO_EXTENSIONS,
  MIDI_EXTENSIONS,
  classifyImportFileName,
  extensionOf,
  isAudioFileName,
  isMidiFileName,
} from "./import-file-types";

describe("extensionOf", () => {
  it("returns lowercase extension without dot", () => {
    expect(extensionOf("song.MID")).toBe("mid");
    expect(extensionOf("track.WaV")).toBe("wav");
  });

  it("returns empty string when there is no extension", () => {
    expect(extensionOf("README")).toBe("");
    expect(extensionOf(".hidden")).toBe("");
  });
});

describe("classifyImportFileName", () => {
  it.each(MIDI_EXTENSIONS)("classifies .%s as midi", (extension) => {
    expect(classifyImportFileName(`lead.${extension}`)).toBe("midi");
    expect(classifyImportFileName(`LEAD.${extension.toUpperCase()}`)).toBe(
      "midi",
    );
  });

  it.each(AUDIO_EXTENSIONS)("classifies .%s as audio", (extension) => {
    expect(classifyImportFileName(`vocal.${extension}`)).toBe("audio");
    expect(classifyImportFileName(`VOCAL.${extension.toUpperCase()}`)).toBe(
      "audio",
    );
  });

  it("returns null for unsupported extensions", () => {
    expect(classifyImportFileName("notes.txt")).toBeNull();
    expect(classifyImportFileName("project.composer")).toBeNull();
    expect(classifyImportFileName("no-extension")).toBeNull();
  });
});

describe("isMidiFileName", () => {
  it("matches midi extensions only", () => {
    expect(isMidiFileName("beat.mid")).toBe(true);
    expect(isMidiFileName("beat.wav")).toBe(false);
  });
});

describe("isAudioFileName", () => {
  it("matches audio extensions only", () => {
    expect(isAudioFileName("vocal.flac")).toBe(true);
    expect(isAudioFileName("vocal.mid")).toBe(false);
  });
});
