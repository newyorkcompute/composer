// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import { ClipCrossfades } from "./ClipCrossfades";

it("marks the overlap between two clips", () => {
  const clip = (id: string, startBeat: number): AudioClip => ({
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id,
    trackId: "track",
    name: id,
    startBeat,
    durationBeats: 4,
    assetPath: `assets/${id}.wav`,
    locked: false,
  });
  const { rerender } = render(
    <ClipCrossfades clips={[clip("a", 0), clip("b", 3)]} pixelsPerBeat={20} />,
  );
  const mark = screen.getByTestId("clip-crossfade");
  expect(mark.style.getPropertyValue("--crossfade-left")).toContain("60px");
  expect(mark.style.getPropertyValue("--crossfade-width")).toContain("20px");

  rerender(<ClipCrossfades clips={[clip("a", 0), clip("b", 4)]} pixelsPerBeat={20} />);
  expect(screen.queryByTestId("clip-crossfade")).toBeNull();
});
