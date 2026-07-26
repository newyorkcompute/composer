// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ZoomGroup } from "./ZoomGroup";

function renderZoomGroup(
  overrides: Partial<{
    label: string;
    percent: number;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onReset: () => void;
    tooltip: string;
  }> = {},
) {
  const props = {
    label: "Time",
    icon: <span data-testid="zoom-icon" />,
    percent: 150,
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onReset: vi.fn(),
    tooltip: "Time zoom help",
    ...overrides,
  };

  return {
    ...props,
    ...render(
      <TooltipProvider>
        <ZoomGroup {...props} />
      </TooltipProvider>,
    ),
  };
}

describe("ZoomGroup", () => {
  it("shows the current zoom percent", () => {
    renderZoomGroup({ percent: 125 });
    expect(screen.getByText("125%")).toBeInTheDocument();
  });

  it("exposes the zoom group label", () => {
    renderZoomGroup({ label: "Pitch height" });
    expect(screen.getByRole("group", { name: "Pitch height" })).toBeInTheDocument();
  });

  it("calls zoom in, zoom out, and reset callbacks", async () => {
    const user = userEvent.setup();
    const { onZoomIn, onZoomOut, onReset } = renderZoomGroup({
      label: "Time",
      percent: 80,
    });

    await user.click(screen.getByRole("button", { name: "Zoom out time" }));
    await user.click(screen.getByRole("button", { name: "Zoom in time" }));
    await user.click(
      screen.getByRole("button", {
        name: "Reset time zoom, currently 80 percent",
      }),
    );

    expect(onZoomOut).toHaveBeenCalledTimes(1);
    expect(onZoomIn).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
