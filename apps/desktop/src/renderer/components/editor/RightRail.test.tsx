// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

import { RightRail, type RightRailProps, type RightRailTab } from "./RightRail";

vi.mock("./ChatPanel", () => ({
  ChatPanel: () => <div>Composer content</div>,
}));
vi.mock("./LoopBrowserPanel", () => ({
  LoopBrowserPanel: () => <div>Loops content</div>,
}));
vi.mock("./PanelResizeSeparator", () => ({
  PanelResizeSeparator: () => null,
}));

function Harness() {
  const [tab, setTab] = useState<RightRailTab>("composer");
  const props: RightRailProps = {
    open: true,
    tab,
    onTabChange: setTab,
    audioTarget: null,
    onAudioTargetClear: vi.fn(),
    onAudioInpaintTargetClear: vi.fn(),
    onAudioReferenceConditioningTargetClear: vi.fn(),
    onAudioStemSeparationTargetClear: vi.fn(),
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

describe("RightRail tabs", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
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

  it("supports arrow-key navigation with roving tab focus", async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const composer = screen.getByRole("tab", { name: "Composer" });
    const loops = screen.getByRole("tab", { name: "Loops" });
    expect(composer).toHaveAttribute("tabindex", "0");
    expect(loops).toHaveAttribute("tabindex", "-1");

    await user.click(loops);
    await user.keyboard("{ArrowLeft}");

    expect(composer).toHaveAttribute("aria-selected", "true");
    expect(composer).toHaveFocus();
    expect(loops).toHaveAttribute("tabindex", "-1");
  });
});
