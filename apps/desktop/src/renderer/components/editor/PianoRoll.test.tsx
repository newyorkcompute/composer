// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { PianoRoll } from "./PianoRoll";
import { mockComposerApi } from "../../../test/composer-api";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

const panelBounds = { min: 120, max: 480, default: 240 };

function renderPianoRoll() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <PianoRoll
      viewTabs={null}
            onCollapsedChange={vi.fn()}
            panelHeight={240}
            onPanelHeightPreview={vi.fn()}
            onPanelHeightChange={vi.fn()}
            panelHeightBounds={panelBounds}
          />
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("PianoRoll", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("prompts to select a MIDI clip when nothing is selected", () => {
    renderPianoRoll();

    expect(screen.getByRole("region", { name: "Piano roll" })).toBeInTheDocument();
    expect(screen.getByText("Select a MIDI clip to edit notes, or right-click a MIDI track to create one")).toBeInTheDocument();
  });
});