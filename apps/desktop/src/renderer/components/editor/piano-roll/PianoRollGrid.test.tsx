// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { NoteName, ScaleName } from "@composer/song";
import { PianoRollGrid } from "./PianoRollGrid";

const pitches = [60, 61, 62, 63, 64, 65, 66];

function renderGrid(projectKey: NoteName, scale: ScaleName) {
  return render(
    <PianoRollGrid
      gridScrollRef={{ current: null }}
      gridContentRef={{ current: null }}
      selectedClip={null}
      selectedSourceDuration={0}
      clipPixelWidth={0}
      contentWidth={400}
      rollHeight={pitches.length * 13}
      rowHeight={13}
      noteHeight={11}
      pixelsPerBeat={24}
      visiblePitches={pitches}
      projectKey={projectKey}
      scale={scale}
      visibleNotes={[]}
      notesLeftInPlace={[]}
      beatGridImage="none"
      marqueeRect={null}
      isDisabled
      isPreviewClip={false}
      isLockedClip={false}
      isNotesEditable={false}
      displaySelectedNoteIdSet={new Set()}
      draggingNoteIdSet={null}
      getIsNoteDragActive={() => false}
      bindNoteElement={() => () => {}}
      onGridScroll={() => {}}
      onGridPointerDown={() => {}}
      onGridPointerMove={() => {}}
      onGridClick={() => {}}
      onNotePointerDown={() => {}}
      onNoteClick={() => {}}
    />,
  );
}

describe("PianoRollGrid scale highlighting", () => {
  it("marks in-scale lanes and keeps chromatic lanes unmarked", () => {
    const { rerender } = renderGrid("C", "major");
    const lanes = () => document.querySelectorAll(".editor-piano-roll-lane");

    expect(lanes()).toHaveLength(7);
    expect(lanes()[0]).toHaveClass("is-white", "is-c-note", "is-in-scale");
    expect(lanes()[1]).toHaveClass("is-black");
    expect(lanes()[1]).not.toHaveClass("is-in-scale");
    expect([...lanes()].filter((lane) => lane.classList.contains("is-in-scale"))).toHaveLength(
      4,
    );

    rerender(
      <PianoRollGrid
        gridScrollRef={{ current: null }}
        gridContentRef={{ current: null }}
        selectedClip={null}
        selectedSourceDuration={0}
        clipPixelWidth={0}
        contentWidth={400}
        rollHeight={pitches.length * 13}
        rowHeight={13}
        noteHeight={11}
        pixelsPerBeat={24}
        visiblePitches={pitches}
        projectKey="C"
        scale="harmonicMinor"
        visibleNotes={[]}
      notesLeftInPlace={[]}
        beatGridImage="none"
        marqueeRect={null}
        isDisabled
        isPreviewClip={false}
        isLockedClip={false}
        isNotesEditable={false}
        displaySelectedNoteIdSet={new Set()}
        draggingNoteIdSet={null}
        getIsNoteDragActive={() => false}
        bindNoteElement={() => () => {}}
        onGridScroll={() => {}}
        onGridPointerDown={() => {}}
        onGridPointerMove={() => {}}
        onGridClick={() => {}}
        onNotePointerDown={() => {}}
        onNoteClick={() => {}}
      />,
    );

    const next = lanes();
    // C harmonic minor: C D Eb F G Ab B. E (64) and A are out; Eb (63) is in.
    expect(next[3]).toHaveClass("is-black", "is-in-scale");
    expect(next[4]).toHaveClass("is-white");
    expect(next[4]).not.toHaveClass("is-in-scale");
    expect(next[6]).not.toHaveClass("is-in-scale");
  });
});
