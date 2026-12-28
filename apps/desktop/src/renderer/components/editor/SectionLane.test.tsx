// @vitest-environment jsdom
import "../../../test/setup-react";
import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangementSessionProvider,
  ScopeRangeSyncProvider,
} from "@/hooks/useArrangementSession";
import { ArrangementZoomProvider } from "@/hooks/useArrangementZoom";
import { ProjectStoreProvider, useProjectStore } from "@/hooks/useProjectStore";
import { SECTION_COLOR_SWATCHES } from "@composer/song/section-edit";
import { createSectionId } from "@composer/song";
import { SectionLane } from "./SectionLane";
import { mockComposerApi } from "../../../test/composer-api";

vi.mock("@/lib/audio/audio-engine", () => ({
  audioEngine: {
    getCurrentBeat: () => 0,
    subscribe: () => () => undefined,
  },
}));

function SeedIntroSection() {
  const { dispatch } = useProjectStore();
  useEffect(() => {
    dispatch({
      type: "ADD_SECTION",
      section: {
        id: createSectionId("sec"),
        name: "Intro",
        startBar: 1,
        endBar: 5,
        color: SECTION_COLOR_SWATCHES[1]!,
      },
    });
  }, [dispatch]);
  return null;
}

function renderSectionLane() {
  return render(
    <ProjectStoreProvider>
      <ArrangementSessionProvider>
        <ScopeRangeSyncProvider>
          <ArrangementZoomProvider>
            <SeedIntroSection />
            <SectionLane />
          </ArrangementZoomProvider>
        </ScopeRangeSyncProvider>
      </ArrangementSessionProvider>
    </ProjectStoreProvider>,
  );
}

describe("SectionLane context menu", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });
  it("opens on section right-click, updates color, renames with focus on input, and deletes", async () => {
    const user = userEvent.setup();
    renderSectionLane();

    const introChip = screen.getByRole("button", { name: "Intro" });
    await user.pointer({ target: introChip, keys: "[MouseRight]" });

    expect(
      await screen.findByRole("menu", { name: "Section actions" }),
    ).toBeInTheDocument();

    const firstColor = SECTION_COLOR_SWATCHES[0]!;
    await user.click(
      screen.getByRole("menuitem", { name: `Set section color ${firstColor}` }),
    );
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    await user.pointer({ target: introChip, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));

    const renameInput = await screen.findByRole("textbox", {
      name: "Section name",
    });
    expect(renameInput).toHaveFocus();
    await user.keyboard("{Escape}");

    await user.pointer({
      target: screen.getByRole("button", { name: "Intro" }),
      keys: "[MouseRight]",
    });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Delete Label" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Intro" })).not.toBeInTheDocument();
    });
  });

  it("supports Shift+F10, arrow navigation, Escape focus return, and Add Section Here", async () => {
    const user = userEvent.setup();
    renderSectionLane();

    const introChip = screen.getByRole("button", { name: "Intro" });
    introChip.focus();
    fireEvent.keyDown(introChip, { key: "F10", shiftKey: true });

    const renameItem = await screen.findByRole("menuitem", { name: "Rename" });
    await waitFor(() => {
      expect(renameItem).toHaveFocus();
    });

    await user.keyboard("{End}");
    expect(
      screen.getByRole("menuitem", { name: "Delete with Music" }),
    ).toHaveFocus();

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(introChip).toHaveFocus();

    await user.pointer({ target: introChip, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    await user.click(screen.getByRole("menuitem", { name: "Delete Label" }));

    const lane = screen.getByLabelText("Song sections");
    await user.pointer({ target: lane, keys: "[MouseRight]" });
    await screen.findByRole("menu", { name: "Section actions" });
    expect(screen.queryByRole("menuitem", { name: "Rename" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Add Section Here" }));

    const renameInput = await screen.findByRole("textbox", {
      name: "Section name",
    });
    expect(renameInput).toHaveFocus();
  });

  const bars = () =>
    screen
      .getAllByRole("button", { name: "Intro" })
      .map((chip) => Math.round(Number.parseFloat(chip.style.getPropertyValue("--section-left"))));

  it("duplicates with its music, selects the copy, and deletes it again", async () => {
    const user = userEvent.setup();
    renderSectionLane();
    const introChip = screen.getByRole("button", { name: "Intro" });
    const start = bars()[0]!;
    await user.pointer({ target: introChip, keys: "[MouseRight]" });
    await user.click(await screen.findByRole("menuitem", { name: /^Duplicate with Music/ }));

    await waitFor(() => expect(bars()).toEqual([start, start * 5]));
    const copy = screen.getAllByRole("button", { name: "Intro" })[1]!;
    expect(copy).toHaveAttribute("aria-pressed", "true");

    await user.pointer({ target: copy, keys: "[MouseRight]" });
    await user.click(await screen.findByRole("menuitem", { name: "Delete with Music" }));
    await waitFor(() => expect(bars()).toEqual([start]));
  });
});
