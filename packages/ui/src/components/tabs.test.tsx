// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tabs, TabsList, TabsPanel, TabsTab, TabsTabIcon } from "./tabs";

describe("Tabs", () => {
  it("shows the page of the tab that was picked", async () => {
    render(
      <Tabs defaultValue="audio" orientation="vertical">
        <TabsList aria-label="Settings">
          <TabsTab value="audio">
            <TabsTabIcon>~</TabsTabIcon>
            Audio
          </TabsTab>
          <TabsTab value="keys">API keys</TabsTab>
        </TabsList>
        <TabsPanel value="audio">Output device</TabsPanel>
        <TabsPanel value="keys">Gemini</TabsPanel>
      </Tabs>,
    );
    expect(screen.getByRole("tabpanel", { name: /Audio/ })).toHaveTextContent("Output device");
    await userEvent.click(screen.getByRole("tab", { name: "API keys" }));
    expect(screen.getByRole("tab", { name: "API keys" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "API keys" })).toHaveTextContent("Gemini");
  });
});
