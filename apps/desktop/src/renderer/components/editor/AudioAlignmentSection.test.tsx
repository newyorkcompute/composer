// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { alignLoop } from "@/lib/editor/match-loop-tempo";
import { AudioAlignmentSection } from "./AudioAlignmentSection";
import {
  buildAudioClipAlignment,
  analyzeDurationDrift,
} from "@composer/desktop/shared/audio-clip-alignment";

describe("AudioAlignmentSection", () => {
  it("shows requested, decoded, drift, and stretch playback notes", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 10,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 120,
    });
    const alignment = buildAudioClipAlignment("stretch", analysis, 120);

    render(<AudioAlignmentSection alignment={alignment} isImportedLoop={false} tempoBpm={120} />);

    expect(screen.getByText("Beat alignment")).toBeTruthy();
    expect(screen.getByText("Requested duration")).toBeTruthy();
    expect(screen.getByText("Decoded source duration")).toBeTruthy();
    expect(screen.getByText("Drift")).toBeTruthy();
    expect(screen.getByText("Alignment mode")).toBeTruthy();
    expect(screen.getByText(/Pitch-preserving time-stretch \(active\)/i)).toBeTruthy();
    expect(screen.getByText(/\+1000ms/i)).toBeTruthy();
    // 5 seconds over 8 requested beats is drift, not a tempo.
    expect(screen.queryByText("Original tempo")).toBeNull();
  });

  it("shows the detected tempo of an imported loop", () => {
    const { alignment } = alignLoop({ bpm: 123, beats: 16 }, (16 * 60) / 123, 120);
    render(<AudioAlignmentSection alignment={alignment} isImportedLoop tempoBpm={120} />);
    expect(screen.getByText("123 BPM")).toBeTruthy();
  });

  it("warns when stretch playback is rate-limited at the current tempo", () => {
    const analysis = analyzeDurationDrift({
      sourceDurationBeats: 160,
      requestedDurationBeats: 8,
      requestedDurationSeconds: 4,
      tempoBpm: 300,
    });
    const alignment = buildAudioClipAlignment("stretch", analysis, 300);

    render(<AudioAlignmentSection alignment={alignment} isImportedLoop={false} tempoBpm={300} />);

    expect(
      screen.getByText(/Stretch playback is rate-limited at 300 BPM/i),
    ).toBeTruthy();
    expect(screen.getByText(/may not reach the intended source endpoint/i)).toBeTruthy();
  });
});
