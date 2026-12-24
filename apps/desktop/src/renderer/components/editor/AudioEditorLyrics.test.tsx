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
