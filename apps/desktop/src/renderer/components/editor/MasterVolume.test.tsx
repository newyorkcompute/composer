// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import type { StoreAction } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createTrackInsert } from "@composer/song/track-inserts";
import { getAutomationLaneUiSnapshot } from "@/lib/editor/automation-lane-ui-store";
import { MasterVolume } from "./MasterVolume";

const onOpenDevices = vi.fn();
const onFadeOut = vi.fn();
const dispatch = vi.fn<(action: StoreAction) => void>();
let setMasterVolume: (volume: number) => void;

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => {
    const [masterVolume, setVolume] = useState(0.5);
    setMasterVolume = setVolume;
    return {
      project: { ...DEMO_PROJECT, masterVolume, masterInserts: [createTrackInsert("eq")] },
      dispatch: (action: StoreAction) => {
        dispatch(action);
        if (action.type === "SET_MASTER_VOLUME") setVolume(action.volume);
      },
    };
  },
}));

vi.mock("@/hooks/useArrangementSession", () => ({
  useArrangementSession: () => ({ snapMode: "1/16" as const }),
}));

describe("MasterVolume", () => {
  beforeEach(() => dispatch.mockReset());

  it("shows the level in decibels and commits a change", async () => {
    const user = userEvent.setup();
    render(<MasterVolume onOpenDevices={onOpenDevices} onFadeOut={onFadeOut} />);
    expect(screen.getByText("−6.0")).toBeInTheDocument();

    screen.getByRole("slider", { name: "Master volume" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "SET_MASTER_VOLUME",
      volume: 0.51,
    });
    expect(screen.getByText("−5.8")).toBeInTheDocument();

    act(() => setMasterVolume(0.5));
    expect(screen.getByText("−6.0")).toBeInTheDocument();
  });

  it("shows how many effects are on and opens them", async () => {
    render(<MasterVolume onOpenDevices={onOpenDevices} onFadeOut={onFadeOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Master FX 1 on" }));
    expect(onOpenDevices).toHaveBeenCalledOnce();
  });

  it("fades out the song and shows the curve", async () => {
    render(<MasterVolume onOpenDevices={onOpenDevices} onFadeOut={onFadeOut} />);
    await userEvent.click(screen.getByRole("button", { name: "Master automation" }));
    await userEvent.click(screen.getByRole("button", { name: "Fade out the song" }));
    const points = [expect.objectContaining({ value: 0.5 }), expect.objectContaining({ value: 0 })];
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "COMMIT_PATCHES",
      patches: [
        {
          type: "setChannelMix",
          channelId: "master",
          mix: { automation: [expect.objectContaining({ target: "master.volume", points })] },
        },
      ],
    });
    expect(getAutomationLaneUiSnapshot()).toMatchObject({
      channelId: "master",
      target: "master.volume",
    });
    expect(onFadeOut).toHaveBeenCalledOnce();
  });

  it("keeps an unfinished change when the saved level changes, and drops it on Escape", () => {
    render(<MasterVolume onOpenDevices={onOpenDevices} onFadeOut={onFadeOut} />);
    const slider = screen.getByRole("slider", { name: "Master volume" });
    slider.focus();
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(screen.getByText("−5.8")).toBeInTheDocument();

    act(() => setMasterVolume(1));
    expect(screen.getByText("−5.8")).toBeInTheDocument();

    fireEvent.keyDown(slider, { key: "Escape" });
    expect(screen.getByText("0.0")).toBeInTheDocument();
  });
});
