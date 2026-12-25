import { describe, expect, it } from "vitest";
import type { AudioClip, MidiClip } from "@composer/song";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";
import type { ClipGroupItem } from "@composer/song/clip-edit";
import {
  buildBaselinePreviewMap,
  clearGeometricClipPreview,
  clipPreviewWidthStyle,
  paintGeometricClipPreview,
  previewClipIdKey,
  type MovePreviewEntry,
} from "./clip-geometric-preview";

const midiClip: MidiClip = {
  id: "clip-midi",
  trackId: "trk-midi",
  name: "MIDI",
  startBeat: 8,
  durationBeats: 4,
  locked: false,
  notes: [],
};

const audioClip: AudioClip = {
  id: "clip-audio",
  trackId: "trk-audio",
  name: "Audio",
  startBeat: 4,
  durationBeats: 8,
  assetPath: "assets/audio/hook.wav",
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

function createMockElement(): HTMLElement {
  const style = new Map<string, string>();
  const classes = new Set<string>();

  return {
    style: {
      get transform() {
        return style.get("transform") ?? "";
      },
      set transform(value: string) {
        style.set("transform", value);
      },
      get width() {
        return style.get("width") ?? "";
      },
      set width(value: string) {
        style.set("width", value);
      },
      getPropertyValue(prop: string) {
        return style.get(prop) ?? "";
      },
      setProperty(prop: string, value: string) {
        style.set(prop, value);
      },
      removeProperty(prop: string) {
        style.delete(prop);
      },
    },
    classList: {
      add(cls: string) {
        classes.add(cls);
      },
      remove(cls: string) {
        classes.delete(cls);
      },
      contains(cls: string) {
        return classes.has(cls);
      },
    },
  } as unknown as HTMLElement;
}

describe("previewClipIdKey", () => {
  it("sorts clip ids for a stable fingerprint", () => {
    const previews = new Map<string, MovePreviewEntry>([
      ["clip-z", { kind: "midi", clip: { ...midiClip, id: "clip-z" } }],
      ["clip-a", { kind: "midi", clip: { ...midiClip, id: "clip-a" } }],
      ["clip-m", { kind: "audio", clip: { ...audioClip, id: "clip-m" } }],
    ]);

    expect(previewClipIdKey(previews)).toBe("clip-a\0clip-m\0clip-z");
    expect(previewClipIdKey(previews)).toBe(
      previewClipIdKey(
        new Map([
          ["clip-m", previews.get("clip-m")!],
          ["clip-z", previews.get("clip-z")!],
          ["clip-a", previews.get("clip-a")!],
        ]),
      ),
    );
  });
});

describe("clipPreviewWidthStyle", () => {
  it("includes scaled beat width and minimum clip width", () => {
    const style = clipPreviewWidthStyle(4, 24);

    expect(style).toContain("max(");
    expect(style).toContain("calc(96px * var(--editor-horizontal-zoom-preview-scale, 1))");
    expect(style).toContain("24px");
  });
});

describe("paintGeometricClipPreview", () => {
  const baseline = { startBeat: 8, durationBeats: 4 };
  const preview = { startBeat: 12, durationBeats: 6 };

  it("shifts a moved clip and leaves its width alone", () => {
    const element = createMockElement();

    paintGeometricClipPreview(element, preview, baseline, 24, "move");

    expect(element.style.transform).toBe(
      "translate3d(calc(96px * var(--editor-horizontal-zoom-preview-scale, 1)), 0, 0)",
    );
    expect(element.style.getPropertyValue("--clip-width")).toBe("");
    expect(element.classList.contains("is-dragging")).toBe(true);
  });

  it.each(["loop-end", "content-end"] as const)("resizes a clip in place for %s", (mode) => {
    const element = createMockElement();

    paintGeometricClipPreview(element, preview, baseline, 24, mode);

    expect(element.style.transform).toBe("");
    expect(element.style.getPropertyValue("--clip-width")).toBe(clipPreviewWidthStyle(6, 24));
    expect(element.classList.contains("is-dragging")).toBe(true);
  });
});

describe("clearGeometricClipPreview", () => {
  it("clears transform and dragging class without touching width", () => {
    const element = createMockElement();
    element.style.transform = "translate3d(24px, 0, 0)";
    element.style.width = "max(calc(96px * var(--editor-horizontal-zoom-preview-scale, 1)), 24px)";
    element.classList.add("is-dragging");

    clearGeometricClipPreview(element);

    expect(element.style.transform).toBe("");
    expect(element.style.width).toBe(
      "max(calc(96px * var(--editor-horizontal-zoom-preview-scale, 1)), 24px)",
    );
    expect(element.classList.contains("is-dragging")).toBe(false);
  });
});

describe("buildBaselinePreviewMap", () => {
  it("collects move items that match requested clip ids", () => {
    const moveItems: ClipGroupItem[] = [
      { kind: "midi", trackId: "trk-midi", trackIndex: 0, clip: midiClip },
      { kind: "audio", trackId: "trk-audio", trackIndex: 1, clip: audioClip },
    ];

    const map = buildBaselinePreviewMap(
      { mode: "move", clipId: midiClip.id, moveItems, midiSourceClip: null },
      [midiClip.id],
    );

    expect(map.size).toBe(1);
    expect(map.get(midiClip.id)).toEqual({ kind: "midi", clip: midiClip });
  });

  it("uses the midi source clip for edge resize drags", () => {
    const map = buildBaselinePreviewMap(
      {
        mode: "loop-end",
        clipId: midiClip.id,
        moveItems: [],
        midiSourceClip: midiClip,
      },
      [midiClip.id],
    );

    expect(map.get(midiClip.id)).toEqual({ kind: "midi", clip: midiClip });
  });

  it("uses the audio source clip for trim and fade drags", () => {
    const map = buildBaselinePreviewMap(
      {
        mode: "trim-start",
        clipId: audioClip.id,
        moveItems: [],
        midiSourceClip: null,
        audioSourceClip: audioClip,
      },
      [audioClip.id],
    );

    expect(map.get(audioClip.id)).toEqual({ kind: "audio", clip: audioClip });
  });
});
