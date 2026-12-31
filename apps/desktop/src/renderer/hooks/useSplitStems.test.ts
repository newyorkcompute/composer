// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const { executeChatTool, toast } = vi.hoisted(() => ({
  executeChatTool: vi.fn(),
  toast: Object.assign(vi.fn(), { dismiss: vi.fn() }),
}));
vi.mock("@/lib/agent/chat-tools", () => ({ executeChatTool }));
vi.mock("@composer/ui/components/toast", () => ({ toast }));
vi.mock("./useProjectStore", () => ({
  useProjectStore: () => ({ store: {}, dispatch: vi.fn(), projectGeneration: 1 }),
}));

import { useSplitStems } from "./useSplitStems";

beforeEach(() => toast.mockClear());

it("says why a clip could not be split", async () => {
  executeChatTool.mockResolvedValue({
    status: "music-provider-error",
    message: "The stem model could not be downloaded.",
  });
  const { result } = renderHook(() => useSplitStems());
  await act(() => result.current("clip-1"));
  expect(toast).toHaveBeenCalledWith(
    expect.objectContaining({ type: "error", title: "The stem model could not be downloaded." }),
  );
});

it("stays quiet when the person stopped it or it worked", async () => {
  const { result } = renderHook(() => useSplitStems());
  executeChatTool.mockResolvedValue({ status: "cancelled", reason: "Music generation was stopped." });
  await act(() => result.current("clip-1"));
  executeChatTool.mockResolvedValue({ status: "stems-added", stemCount: 4 });
  await act(() => result.current("clip-1"));
  expect(toast).not.toHaveBeenCalled();
});
