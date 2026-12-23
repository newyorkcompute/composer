// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { MasterVolume } from "./MasterVolume";

const dispatch = vi.fn();

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({
    project: { ...DEMO_PROJECT, masterVolume: 0.5 },
    dispatch,
  }),
}));

describe("MasterVolume", () => {
  it("shows the level in decibels and commits a change", async () => {
    const user = userEvent.setup();
    render(<MasterVolume />);
    expect(screen.getByText("−6.0")).toBeInTheDocument();

    screen.getByRole("slider", { name: "Master volume" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "SET_MASTER_VOLUME",
      volume: 0.51,
    });
  });
});
