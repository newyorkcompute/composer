// @vitest-environment jsdom
import "../../../../test/setup-react";
import { useRef, useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import type { DrumView } from "@/lib/editor/detail-track";
import { DrumViewTabs } from "./DrumViewTabs";

function Panel() {
  const [view, setView] = useState<DrumView>("steps");
  const takesFocusRef = useRef(false);
  // Each view has its own header, and so its own copy of the tabs.
  return <DrumViewTabs key={view} view={view} onViewChange={setView} takesFocusRef={takesFocusRef} />;
}

it("keeps keyboard focus on the tabs when they switch the view", async () => {
  const user = userEvent.setup();
  render(<Panel />);
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("radio", { name: "Notes" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Notes" })).toHaveFocus();
});
