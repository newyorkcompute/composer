import { describe, expect, it } from "vitest";
import { mergeIntoPreview, mergePreviewTransaction } from "./preview-transaction";
import { createInitialStore } from "./store";
import type { PreviewTransaction } from "./types";

describe("mergeIntoPreview", () => {
  // Layering intentionally reads only the active take's accumulated patches.
  it("accumulates visible and commit-only patches from the active take across layered previews", () => {
    const firstTransaction: PreviewTransaction = {
      takes: [
        {
          id: "take-1",
          name: "First",
          patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: midiClip("clip-1") }],
          commitOnlyPatches: [
            {
              type: "addSection",
              section: {
                id: "sec-1",
                name: "Verse",
                startBar: 0,
                endBar: 8,
              },
            },
          ],
        },
      ],
      activeTakeId: "take-1",
    };
    let store = createInitialStore();
    store = {
      ...store,
      preview: {
        takes: firstTransaction.takes,
        activeTakeId: firstTransaction.activeTakeId,
      },
    };

    const secondTransaction: PreviewTransaction = {
      takes: [
        {
          id: "take-2",
          name: "Second",
          patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: midiClip("clip-2") }],
          commitOnlyPatches: [
            {
              type: "addSection",
              section: {
                id: "sec-2",
                name: "Chorus",
                startBar: 8,
                endBar: 16,
              },
            },
          ],
        },
      ],
      activeTakeId: "take-2",
    };

    const merged = mergeIntoPreview(store, secondTransaction);
    expect(merged.takes[0].patches).toHaveLength(2);
    expect(merged.takes[0].commitOnlyPatches).toHaveLength(2);
    expect(merged.takes[0].commitOnlyPatches?.[0]).toMatchObject({
      section: { name: "Verse" },
    });
    expect(merged.takes[0].commitOnlyPatches?.[1]).toMatchObject({
      section: { name: "Chorus" },
    });
  });

  it("matches mergeIntoPreview when given the same active take", () => {
    const activeTake = {
      id: "take-1",
      name: "First",
      patches: [{ type: "addMidiClip" as const, trackId: "trk-drums", clip: midiClip("clip-1") }],
    };
    const transaction: PreviewTransaction = {
      takes: [
        {
          id: "take-2",
          name: "Second",
          patches: [{ type: "addMidiClip", trackId: "trk-drums", clip: midiClip("clip-2") }],
        },
      ],
      activeTakeId: "take-2",
    };

    expect(mergePreviewTransaction(activeTake, transaction)).toEqual(
      mergeIntoPreview(
        {
          ...createInitialStore(),
          preview: { takes: [activeTake], activeTakeId: activeTake.id },
        },
        transaction,
      ),
    );
  });
});

function midiClip(id: string) {
  return {
    id,
    trackId: "trk-drums",
    name: "Clip",
    startBeat: 0,
    durationBeats: 4,
    locked: false,
    notes: [],
  };
}
