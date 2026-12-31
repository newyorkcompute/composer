// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RightRail, type RightRailProps } from "./RightRail";

vi.mock("./ChatPanel", () => ({
  ChatPanel: ({ onClose }: { onClose?: () => void }) => <button onClick={onClose}>Close the chat</button>,
}));
vi.mock("./PanelResizeSeparator", () => ({
  PanelResizeSeparator: () => null,
}));

function Harness({ onClose = vi.fn() }: { onClose?: () => void }) {
  const props: RightRailProps = {
    open: true,
    onClose,
    audioTarget: null,
    onAudioTargetClear: vi.fn(),
    moveCycleWithBars: vi.fn(),
    onAudioInpaintTargetClear: vi.fn(),
    onAudioReferenceConditioningTargetClear: vi.fn(),
    desktopWidth: 360,
    onDesktopWidthPreview: vi.fn(),
    onDesktopWidthChange: vi.fn(),
    desktopWidthBounds: { min: 280, max: 640, default: 360 },
    mobileHeight: 360,
    onMobileHeightPreview: vi.fn(),
    onMobileHeightChange: vi.fn(),
    mobileHeightBounds: { min: 200, max: 600, default: 360 },
    layoutBreakpoint: 680,
  };
  return <RightRail {...props} />;
}

describe("RightRail", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the composer chat, which can close it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);

    await user.click(screen.getByRole("button", { name: "Close the chat" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
