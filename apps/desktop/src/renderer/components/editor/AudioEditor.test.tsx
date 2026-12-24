// @vitest-environment jsdom
import "../../../test/setup-react";
import { mockAudioClipEdits } from "../../../test/audio-clip-edits";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import { AudioEditor } from "./AudioEditor";

vi.mock("./useAudioEditorSelection", () => ({
  useAudioEditorSelection: () => ({
    project: {
      tempo: 120,
      timeSignature: { beatsPerBar: 4, beatUnit: 4 },
      selection: { barRange: null },
    },
    selectedClipContext: null,
    selectedClip: null,
    isPreviewClip: false,
    isLocked: false,
    isDisabled: true,
  }),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({ project: DEMO_PROJECT, dispatch: vi.fn() }),
}));

const panelBounds = { min: 120, max: 480, default: 240 };

describe("AudioEditor", () => {
  it("shows the empty inspector message when no audio clip is selected", () => {
    render(
      <AudioEditor
      viewTabs={null}
        clipEdits={mockAudioClipEdits()}
        collapsed={false}
        onCollapsedChange={vi.fn()}
        panelHeight={240}
        onPanelHeightPreview={vi.fn()}
        onPanelHeightChange={vi.fn()}
        panelHeightBounds={panelBounds}
      />,
    );

    expect(screen.getByRole("region", { name: "Audio editor" })).toBeInTheDocument();
    expect(screen.getByText("Audio inspector")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Select an audio clip in the arrangement to inspect its waveform and envelope.",
      ),
    ).toBeInTheDocument();
  });
});