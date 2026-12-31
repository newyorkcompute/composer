// @vitest-environment jsdom
import "../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "@composer/ui/components/toast";
import { expect, it, vi } from "vitest";

const { executeChatTool } = vi.hoisted(() => ({ executeChatTool: vi.fn() }));
vi.mock("@/lib/agent/chat-tools", () => ({ executeChatTool }));
vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({ store: {}, dispatch: vi.fn(), projectGeneration: 1 }),
}));

import { useSplitStems } from "./useSplitStems";

function Harness() {
  const split = useSplitStems();
  return (
    <>
      <button onClick={() => void split("clip-1")}>Split</button>
      <Toaster />
    </>
  );
}

const FAILURE = "The stem model could not be downloaded.";

it("says why a clip could not be split, and nothing when it was stopped or worked", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const split = () => user.click(screen.getByRole("button", { name: "Split" }));

  executeChatTool.mockResolvedValue({ status: "cancelled", reason: "Music generation was stopped." });
  await split();
  executeChatTool.mockResolvedValue({ status: "stems-added", stemCount: 4 });
  await split();
  expect(executeChatTool).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("button", { name: "Close notification" })).not.toBeInTheDocument();

  executeChatTool.mockResolvedValue({ status: "cancelled", message: "The clip was deleted." });
  await split();
  expect(await screen.findByText("The clip was deleted.")).toBeVisible();

  executeChatTool.mockResolvedValue({ status: "music-provider-error", message: FAILURE });
  await split();
  expect(await screen.findByText(FAILURE)).toBeVisible();
});
