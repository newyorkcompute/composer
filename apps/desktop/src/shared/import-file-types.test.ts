import { describe, expect, it } from "vitest";
import {
  AUDIO_EXTENSIONS,
  MIDI_EXTENSIONS,
  MUSICXML_EXTENSIONS,
  classifyImportFileName,
  extensionOf,
  isAudioFileName,
  isMidiFileName,
  isMusicXmlFileName,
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

  it("classifies .musicxml as musicxml but not bare .xml", () => {
    expect(classifyImportFileName("score.musicxml")).toBe("musicxml");
    expect(classifyImportFileName("SCORE.MUSICXML")).toBe("musicxml");
    expect(classifyImportFileName("config.xml")).toBeNull();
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

describe("isMusicXmlFileName", () => {
  it.each(MUSICXML_EXTENSIONS)("matches .%s for dialogs", (extension) => {
    expect(isMusicXmlFileName(`part.${extension}`)).toBe(true);
    expect(isMusicXmlFileName(`part.${extension.toUpperCase()}`)).toBe(true);
  });

  it("does not match unrelated extensions", () => {
    expect(isMusicXmlFileName("notes.mid")).toBe(false);
  });
});

describe("isAudioFileName", () => {
  it("matches audio extensions only", () => {
    expect(isAudioFileName("vocal.flac")).toBe(true);
    expect(isAudioFileName("vocal.mid")).toBe(false);
  });
});
