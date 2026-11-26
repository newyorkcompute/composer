// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createAgent } from "@ui-sdk/react/agent";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SelectField } from "./select-field";

const agent = createAgent();

describe("SelectField", () => {
  it("renders selected label before opening and updates via click and keyboard", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onValueChange = vi.fn();

    function ControlledSelect() {
      const [value, setValue] = useState("major");
      return (
        <div>
          <label htmlFor="scale-select">Scale</label>
          <SelectField
            id="scale-select"
            value={value}
            onValueChange={onValueChange}
            onChange={(event) => {
              onChange(event.target.value);
              setValue(event.target.value);
            }}
          >
            <option value="major">Major</option>
            <option value="minor">Natural Minor</option>
            <option value="dorian">Dorian</option>
          </SelectField>
        </div>
      );
    }

    render(<ControlledSelect />);

    const trigger = screen.getByRole("combobox", { name: "Scale" });
    expect(trigger).toHaveTextContent("Major");

    await user.click(trigger);
    const listbox = screen.getByRole("listbox");
    await user.click(within(listbox).getByRole("option", { name: "Dorian" }));

    expect(onChange).toHaveBeenCalledWith("dorian");
    expect(onValueChange).toHaveBeenCalledWith("dorian");
    expect(trigger).toHaveTextContent("Dorian");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    trigger.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{ArrowUp}{Enter}");
    expect(trigger).toHaveTextContent("Natural Minor");
    expect(trigger).toHaveFocus();
  });

  it("handles empty-string option values and wrapping <label> elements", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    function WrappedSelect() {
      const [value, setValue] = useState("");
      return (
        <label>
          <span>Creator</span>
          <SelectField
            value={value}
            aria-label="Filter by creator"
            onChange={(event) => {
              onChange(event.target.value);
              setValue(event.target.value);
            }}
          >
            <option value="">All creators</option>
            <option value="self">Mine</option>
            <option value="workspace">Workspace</option>
          </SelectField>
        </label>
      );
    }

    render(<WrappedSelect />);

    const trigger = screen.getByRole("combobox", { name: "Filter by creator" });
    expect(trigger).toHaveTextContent("All creators");

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "Mine" }));
    expect(onChange).toHaveBeenLastCalledWith("self");
    expect(trigger).toHaveTextContent("Mine");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(screen.getByRole("option", { name: "All creators" }));
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(trigger).toHaveTextContent("All creators");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("renders optgroups, respects disabled options and disabled select", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    const { rerender } = render(
      <SelectField
        value="piano"
        aria-label="Lead instrument"
        onChange={(event) => onChange(event.target.value)}
      >
        <optgroup label="Keys">
          <option value="piano">Grand Piano</option>
          <option value="organ" disabled>
            Organ
          </option>
        </optgroup>
        <optgroup label="Synth">
          <option value="lead">Square Lead</option>
        </optgroup>
      </SelectField>,
    );

    const trigger = screen.getByRole("combobox", { name: "Lead instrument" });
    expect(trigger).toHaveTextContent("Grand Piano");

    await user.click(trigger);
    const keysGroup = screen.getByRole("group", { name: "Keys" });
    const synthGroup = screen.getByRole("group", { name: "Synth" });
    expect(within(keysGroup).getByRole("option", { name: "Grand Piano" })).toBeInTheDocument();
    expect(within(keysGroup).getByRole("option", { name: "Organ" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );

    await user.click(within(keysGroup).getByRole("option", { name: "Organ" }));
    expect(onChange).not.toHaveBeenCalled();

    await user.click(within(synthGroup).getByRole("option", { name: "Square Lead" }));
    expect(onChange).toHaveBeenCalledWith("lead");

    rerender(
      <SelectField
        value="lead"
        disabled
        aria-label="Lead instrument"
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="lead">Square Lead</option>
      </SelectField>,
    );
    expect(trigger).toBeDisabled();
  });

  it("exposes options to the UI SDK agent", async () => {
    const onChange = vi.fn();

    function AgentSelect() {
      const [value, setValue] = useState("private");
      return (
        <SelectField
          value={value}
          aria-label="Profile visibility"
          onChange={(event) => {
            onChange(event.target.value);
            setValue(event.target.value);
          }}
        >
          <option value="private">Private</option>
          <option value="workspace">Workspace</option>
        </SelectField>
      );
    }

    render(<AgentSelect />);

    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more");
    for (const entry of components) {
      expect(
        entry.label,
        `${entry.component} ${entry.ref} has no name`,
      ).toBeTruthy();
    }
    expect(components.map((entry) => entry.label)).toContain("Profile visibility");

    const result = await agent.act({
      steps: [
        { ref: "Profile visibility", action: "setValue", args: ["Workspace"] },
      ],
    });
    expect(result.ok, result.error?.message).toBe(true);
    expect(onChange).toHaveBeenCalledWith("workspace");
    expect(
      screen.getByRole("combobox", { name: "Profile visibility" }),
    ).toHaveTextContent("Workspace");
  });
});
