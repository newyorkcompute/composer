// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { TimelineRuler } from "./TimelineRuler";
import { mockComposerApi } from "../../../test/composer-api";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

vi.mock("@/hooks/usePlayback", () => ({
  usePlayback: () => ({
    isPlaying: false,
    play: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
  }),
}));

function renderRuler() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            <div className="editor-timeline-scroll">
              <TimelineRuler />
            </div>
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("TimelineRuler", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("exposes the playhead slider and bar numbers for the default time signature", async () => {
    renderRuler();

    expect(
      screen.getByRole("slider", { name: "Timeline playhead position" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });
});