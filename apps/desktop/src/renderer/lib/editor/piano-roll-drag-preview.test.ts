import { describe, expect, it } from "vitest";
import { paintNoteDragPreviewStyles } from "./piano-roll-drag-preview";

function createMockNoteElement() {
  const style = { left: "", width: "", top: "" };
  return { style } as unknown as HTMLElement;
}

describe("paintNoteDragPreviewStyles", () => {
  it("sets left, width, and top on selected note elements", () => {
    const el = createMockNoteElement();
    const noteElementsById = new Map([["n1", el]]);

    paintNoteDragPreviewStyles({
      notes: [
        {
          id: "n1",
          startBeat: 8,
          durationBeats: 2,
          pitch: 60,
        },
        {
          id: "n2",
          startBeat: 4,
          durationBeats: 1,
          pitch: 64,
        },
      ],
      selectedIds: ["n1"],
      clipStartBeat: 4,
      pixelsPerBeat: 24,
      rowHeight: 20,
      noteElementsById,
    });

    expect(el.style.left).toBe("96px");
    expect(el.style.width).toBe("48px");
    expect(el.style.top).toBe("1341px");
  });

  it("enforces a minimum note width of 6px", () => {
    const el = createMockNoteElement();
    const noteElementsById = new Map([["n1", el]]);

    paintNoteDragPreviewStyles({
      notes: [
        {
          id: "n1",
          startBeat: 0,
          durationBeats: 0.01,
          pitch: 60,
        },
      ],
      selectedIds: ["n1"],
      clipStartBeat: 0,
      pixelsPerBeat: 1,
      rowHeight: 20,
      noteElementsById,
    });

    expect(el.style.width).toBe("6px");
  });
});
