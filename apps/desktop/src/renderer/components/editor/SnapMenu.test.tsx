// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ArrangementSessionProvider } from "@/hooks/useArrangementSession";
import { DEFAULT_PROJECT_VIEW_STATE } from "@composer/desktop/shared/project-view-state";
import { SnapMenu } from "./SnapMenu";

const project = vi.hoisted(() => ({ timeSignature: { beatsPerBar: 4, beatUnit: 4 } }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({ project, store: { contentRevision: 0 } }),
  useProjectStoreMeta: () => {
    const [viewState, updateViewState] = useState(DEFAULT_PROJECT_VIEW_STATE);
    return { viewState, updateViewState };
  },
}));

beforeEach(() => {
  project.timeSignature = { beatsPerBar: 4, beatUnit: 4 };
});

const agent = createAgent();

const menu = () => (
  <ArrangementSessionProvider>
    <SnapMenu />
  </ArrangementSessionProvider>
);
const renderMenu = () => render(menu());

describe("SnapMenu", () => {
  it("selects snap modes through the radio menu and closes on select", async () => {
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole("button", { name: "Snap 1/16" });
    await user.click(trigger);

    expect(
      screen.getByRole("menuitemradio", { name: /Sixteenth notes/ }),
    ).toHaveAttribute("aria-checked", "true");

    await user.click(screen.getByRole("menuitemradio", { name: /^Bar/ }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Snap Bar" }),
    ).toBeInTheDocument();
  });

  it("snaps to eighth notes, the beat of 6/8, when set to beats", async () => {
    const user = userEvent.setup();
    const { rerender } = renderMenu();
    await user.click(screen.getByRole("button", { name: "Snap 1/16" }));
    await user.click(screen.getByRole("menuitemradio", { name: /^Beat/ }));

    project.timeSignature = { beatsPerBar: 6, beatUnit: 8 };
    rerender(menu());
    await user.click(screen.getByRole("button", { name: "Snap 1/8" }));

    expect(screen.queryByRole("menuitemradio", { name: /^Beat/ })).not.toBeInTheDocument();
  });

  it("supports keyboard navigation across snap options", async () => {
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole("button", { name: "Snap 1/16" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitemradio", { name: /^Bar/ })).toHaveFocus();

    await user.keyboard("{ArrowDown}{Enter}");
    expect(
      screen.getByRole("button", { name: "Snap Beat" }),
    ).toHaveFocus();
  });

  it("exposes the Snap grid menu to the UI SDK agent", async () => {
    renderMenu();

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Snap 1/16");

    const result = await agent.act({
      steps: [{ ref: "Snap 1/16", action: "press", args: ["Off"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(
      screen.getByRole("button", { name: "Snap Off" }),
    ).toBeInTheDocument();
  });
});
