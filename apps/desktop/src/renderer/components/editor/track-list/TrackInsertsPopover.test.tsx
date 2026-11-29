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
    expect(screen.getByText("EQ → Compressor → Reverb")).toBeInTheDocument();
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

    const knob = screen.getByRole("slider", { name: "Lead Low" });
    expect(knob).not.toHaveAttribute("data-disabled");

    knob.focus();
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
    const knob = screen.getByRole("slider", { name: "Lead Low" });
    expect(knob).toHaveAttribute("data-disabled");
    expect(screen.queryByText(/changes apply on release/i)).not.toBeInTheDocument();
  });

  it("uses track id for knob control ids with duplicate track names", async () => {
    const user = userEvent.setup();
    renderPopover(
      <TrackInsertsPopover
        track={createMidiTrackFixture({ id: "trk-dup-a", name: "Drums & FX" })}
        dispatch={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Drums & FX effects (0 enabled)" }));
    const knob = screen.getByRole("slider", { name: "Drums & FX Low" });
    expect(knob).toHaveAttribute("id", "popover-trk-dup-a-eq-lowDb");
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

    const knob = screen.getByRole("slider", { name: "Lead Low" });
    knob.focus();
    await user.keyboard("{ArrowRight}");

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_TRACK_INSERT_PARAM",
      trackId: "trk-test",
      slot: "eq",
      param: "lowDb",
      value: 0.5,
    });
  });

  it("renders rotary knobs for EQ Low Mid High", async () => {
    const user = userEvent.setup();
    renderPopover(<TrackInsertsPopover track={createMidiTrackFixture()} dispatch={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Lead effects (0 enabled)" }));

    expect(screen.getByRole("slider", { name: "Lead Low" })).toHaveAttribute(
      "data-slot",
      "rotary-knob",
    );
    expect(screen.getByRole("slider", { name: "Lead Mid" })).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Lead High" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Device chain" })).toBeInTheDocument();
  });
});
