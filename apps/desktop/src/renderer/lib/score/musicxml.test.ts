import { describe, expect, it } from "vitest";
import { DEMO_PROJECT, type MidiClip } from "@/lib/project";
import {
  exportClipMusicXml,
  exportProjectMusicXml,
  importMusicXmlToNotes,
  projectHasExportableMusicXml,
} from "./musicxml";

describe("musicxml", () => {
  it("projectHasExportableMusicXml mirrors MIDI export availability", () => {
    expect(projectHasExportableMusicXml(DEMO_PROJECT)).toBe(true);
  });

  it("round-trips clip notes through MusicXML", () => {
    const track = DEMO_PROJECT.tracks.find((t) => t.kind === "midi");
    const clip = track?.clips[0] as MidiClip | undefined;
    expect(clip).toBeDefined();
    if (!clip) return;

    const xml = exportClipMusicXml(clip, {
      title: DEMO_PROJECT.name,
      key: DEMO_PROJECT.key,
      scale: DEMO_PROJECT.scale,
      timeSignature: DEMO_PROJECT.timeSignature,
    });

    const imported = importMusicXmlToNotes(xml, clip.startBeat);
    expect(imported.notes.length).toBeGreaterThan(0);
    for (const original of clip.notes) {
      const match = imported.notes.find(
        (n) =>
          n.pitch === original.pitch &&
          Math.abs(n.startBeat - original.startBeat) < 0.01,
      );
      expect(match).toBeDefined();
      if (match) {
        expect(Math.abs(match.durationBeats - original.durationBeats)).toBeLessThan(
          0.2,
        );
      }
    }
  });

  it("exports a multi-part project score", () => {
    const xml = exportProjectMusicXml(DEMO_PROJECT);
    expect(xml).toContain("<score-partwise");
    expect(xml).toContain("<part ");
    const imported = importMusicXmlToNotes(xml, 0);
    expect(imported.notes.length).toBeGreaterThan(0);
  });
});