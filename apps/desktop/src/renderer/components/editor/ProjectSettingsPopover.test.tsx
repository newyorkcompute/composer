// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Project, StoreAction } from "@/lib/project";
import { DEMO_PROJECT } from "@/lib/project/demo";
import { ProjectSettingsPopover } from "./ProjectSettingsPopover";

const dispatchMock = vi.fn<(action: StoreAction) => void>();

type PopoverProject = Pick<
  Project,
  | "tempo"
  | "key"
  | "scale"
  | "lengthBars"
  | "timeSignature"
  | "tempoMap"
  | "meterMap"
>;

const initialPopoverProject: PopoverProject = {
  tempo: 120,
  key: "C",
  scale: "naturalMinor",
  lengthBars: 8,
  timeSignature: DEMO_PROJECT.timeSignature,
  tempoMap: DEMO_PROJECT.tempoMap,
  meterMap: DEMO_PROJECT.meterMap,
};

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => {
    const [project, setProject] = useState<PopoverProject>(initialPopoverProject);
    const dispatch = (action: StoreAction) => {
      dispatchMock(action);
      if (action.type === "SET_KEY") {
        setProject((prev) => ({ ...prev, key: action.key }));
      } else if (action.type === "SET_SCALE") {
        setProject((prev) => ({ ...prev, scale: action.scale }));
      } else if (action.type === "SET_TEMPO") {
        setProject((prev) => ({ ...prev, tempo: action.tempo }));
      } else if (action.type === "SET_LENGTH_BARS") {
        setProject((prev) => ({ ...prev, lengthBars: action.lengthBars }));
      } else if (action.type === "SET_TIME_SIGNATURE") {
        setProject((prev) => ({ ...prev, timeSignature: action.timeSignature }));
      }
    };
    return { project, dispatch };
  },
}));

const agent = createAgent();

describe("ProjectSettingsPopover", () => {
  it("opens, changes key/scale via nested SelectField without closing popover, and dismisses cleanly on Escape", async () => {
    dispatchMock.mockReset();
    const user = userEvent.setup();
    render(<ProjectSettingsPopover />);

    const trigger = screen.getByRole("button", { name: "Project settings" });
    await user.click(trigger);

    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();

    const keySelect = screen.getByRole("combobox", { name: "Key" });
    expect(keySelect).toHaveTextContent("C");
    await user.click(keySelect);
    await user.click(screen.getByRole("option", { name: "D" }));

    expect(dispatchMock).toHaveBeenCalledWith({ type: "SET_KEY", key: "D" });
    expect(keySelect).toHaveTextContent("D");
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();

    const scaleSelect = screen.getByRole("combobox", { name: "Scale" });
    await user.click(scaleSelect);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();
    expect(scaleSelect).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("supports a custom trigger element like TransportBar", async () => {
    const user = userEvent.setup();
    render(
      <ProjectSettingsPopover
        trigger={
          <button
            type="button"
            aria-label="Key C Natural Minor. Open project settings"
          >
            Cm
          </button>
        }
      />,
    );

    const trigger = screen.getByRole("button", {
      name: "Key C Natural Minor. Open project settings",
    });
    await user.click(trigger);
    expect(
      screen.getByRole("dialog", { name: "Project settings" }),
    ).toBeInTheDocument();
  });

  it("exposes Project settings popover and selects to the UI SDK agent", async () => {
    dispatchMock.mockReset();
    render(<ProjectSettingsPopover open />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    const labels = components.map((entry) => entry.label);
    expect(labels).toContain("Project settings");
    expect(labels).toContain("Key");
    expect(labels).toContain("Scale");

    const result = await agent.act({
      steps: [{ ref: "Scale", action: "setValue", args: ["Dorian"] }],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(dispatchMock).toHaveBeenCalledWith({
      type: "SET_SCALE",
      scale: "dorian",
    });
    expect(screen.getByRole("combobox", { name: "Scale" })).toHaveTextContent(
      "Dorian",
    );
  });
});
