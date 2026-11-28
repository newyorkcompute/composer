// @vitest-environment jsdom
import "../../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { publishTrackInsertWarning, resetTrackInsertWarningStoreForTests } from "@/lib/audio/track-insert-warning-store";
import { createDefaultTrackInserts } from "@composer/desktop/shared/track-inserts";
import { TrackInsertsPopover } from "./TrackInsertsPopover";
import { createMidiTrackFixture } from "./track-insert-test-fixtures";

function renderPopover(
  ui: React.ReactElement<typeof TrackInsertsPopover>,
) {
  return render(ui);
}

describe("TrackInsertsPopover", () => {
  it("opens via mouse and keyboard with chain order labels", async () => {
    const user = userEvent.setup();
    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: "Lead effects (0 enabled)" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Lead" })).toBeInTheDocument();
    expect(screen.getByText("EQ → Compressor → Reverb → Plugins")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Plugin rack" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add plugin" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "EQ" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Compressor" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Reverb" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("focuses first enable toggle when opened via keyboard", async () => {
    const user = userEvent.setup();
    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: "Lead effects (0 enabled)" });
    trigger.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("button", { name: "Enable EQ" })).toHaveFocus();
  });

  it("focuses track heading when locked track opens via keyboard", async () => {
    const user = userEvent.setup();
    renderPopover(
      <TrackInsertsPopover track={createMidiTrackFixture({ locked: true })} dispatch={vi.fn()} />,
    );

    const trigger = screen.getByRole("button", { name: "Lead effects (0 enabled)" });
    trigger.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("heading", { name: "Lead" })).toHaveFocus();
  });

  it("shows active enabled count on the FX trigger", () => {
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;
    inserts.reverb.bypass = false;

    renderPopover(
      <TrackInsertsPopover
        track={createMidiTrackFixture({ inserts })}
        dispatch={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Lead effects (2 enabled)" });
    expect(trigger).toHaveClass("is-active");
    expect(within(trigger).getByText("2")).toBeInTheDocument();
  });

  it("does not mark FX active for hosted plugins alone", () => {
    renderPopover(
      <TrackInsertsPopover
        track={createMidiTrackFixture({
          fxRack: [
            {
              instanceId: "fx-1",
              pluginId: "composer.builtin.delay",
              bypass: false,
              params: { delayTime: 0.25, feedback: 0.3, wet: 0.5 },
            },
          ],
        })}
        dispatch={vi.fn()}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Lead effects (0 enabled)" });
    expect(trigger).not.toHaveClass("is-active");
    expect(within(trigger).queryByText("1")).not.toBeInTheDocument();
  });

  it("dispatches bypass and reset actions once", async () => {
    const user = userEvent.setup();
    const dispatch = vi.fn();
    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={dispatch} />);

    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));

    await user.click(screen.getByRole("button", { name: "Enable EQ" }));
    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSERT_BYPASS",
      trackId: "trk-test",
      slot: "eq",
      bypass: false,
    });

    dispatch.mockClear();
    await user.click(screen.getByRole("button", { name: "Reset EQ" }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({
      type: "RESET_TRACK_INSERT",
      trackId: "trk-test",
      slot: "eq",
      preserveBypass: true,
    });
  });

  it("allows adjusting params while slot is bypassed", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const dispatch = vi.fn();
    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={dispatch} />);

    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));

    const slider = screen.getByRole("slider", { name: "Lead Low" });
    expect(slider.closest('[data-slot="slider"]')).not.toHaveAttribute("data-disabled");

    slider.focus();
    await user.keyboard("{ArrowRight}");

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSERT_PARAM",
      trackId: "trk-test",
      slot: "eq",
      param: "lowDb",
      value: 0.5,
    });
  });

  it("disables controls and shows locked note for locked tracks", async () => {
    const user = userEvent.setup();
    renderPopover(
      <TrackInsertsPopover track={createMidiTrackFixture({ locked: true })} dispatch={vi.fn()} />,
    );

    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));
    expect(screen.getByRole("note")).toHaveTextContent("Track is locked");
    expect(screen.getByRole("button", { name: "Enable EQ" })).toBeDisabled();
    const slider = screen.getByRole("slider", { name: "Lead Low" });
    expect(slider.closest('[data-slot="slider"]')).toHaveAttribute("data-disabled");
    expect(screen.queryByText("Changes apply on release")).not.toBeInTheDocument();
  });

  it("uses track id for slider control ids with duplicate track names", async () => {
    const user = userEvent.setup();
    renderPopover(
      <TrackInsertsPopover
        track={createMidiTrackFixture({ id: "trk-dup-a", name: "Drums & FX" })}
        dispatch={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Drums & FX effects (0 enabled)" }));
    const slider = screen.getByRole("slider", { name: "Drums & FX Low" });
    expect(slider.closest('[data-slot="slider"]')).toHaveAttribute("id", "trk-dup-a-eq-lowDb");
  });

  it("shows dismissible insert warnings for the track", async () => {
    resetTrackInsertWarningStoreForTests();
    const user = userEvent.setup();
    publishTrackInsertWarning({
      trackId: "trk-test",
      slot: "reverb",
      message: "Reverb impulse failed to generate; slot bypassed.",
    });

    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Reverb impulse failed");
    await user.click(screen.getByRole("button", { name: "Dismiss reverb warning" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("commits keyboard arrow adjustments immediately", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const dispatch = vi.fn();
    const inserts = createDefaultTrackInserts();
    inserts.eq.bypass = false;

    renderPopover(
      <TrackInsertsPopover track={createMidiTrackFixture({ inserts })} dispatch={dispatch} />,
    );

    await user.click(screen.getByRole("button", { name: "Lead effects (1 enabled)" }));

    const slider = screen.getByRole("slider", { name: "Lead Low" });
    slider.focus();
    await user.keyboard("{ArrowRight}");

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSERT_PARAM",
      trackId: "trk-test",
      slot: "eq",
      param: "lowDb",
      value: 0.5,
    });
  });
});
