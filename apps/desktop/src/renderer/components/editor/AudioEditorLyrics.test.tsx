// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { AudioClip } from "@composer/song";
import { AudioEditorLyrics } from "./AudioEditorLyrics";

const clip = (generationMetadata?: object) => ({ generationMetadata }) as AudioClip;

it("shows the words of a sung clip, and nothing for other clips", () => {
  const { container, rerender } = render(<AudioEditorLyrics clip={clip()} />);
  expect(container).toBeEmptyDOMElement();

  rerender(<AudioEditorLyrics clip={clip({ provider: "lyria" })} />);
  expect(container).toBeEmptyDOMElement();

  rerender(
    <AudioEditorLyrics clip={clip({ provider: "lyria", lyrics: "[Verse]\nFalling slow" })} />,
  );
  expect(screen.getByRole("region", { name: "Lyrics" })).toHaveTextContent(
    "[Verse] Falling slow",
  );
});

it("reads the words of an ElevenLabs song from its sections", () => {
  const song = {
    provider: "elevenlabs",
    generationMode: "prompt",
    providerCompositionPlan: {
      chunks: [
        { kind: "generation", text: "[Verse]\nFalling slow" },
        { kind: "generation", text: "[Chorus]\nHold on" },
      ],
    },
  };
  const { container, rerender } = render(<AudioEditorLyrics clip={clip(song)} />);
  expect(container).toBeEmptyDOMElement();

  const wordTimestamps = [{ word: "Falling", startMs: 0, endMs: 300 }];
  rerender(<AudioEditorLyrics clip={clip({ ...song, wordTimestamps })} />);
  expect(screen.getByRole("region", { name: "Lyrics" })).toHaveTextContent(
    "[Verse] Falling slow [Chorus] Hold on",
  );
});
