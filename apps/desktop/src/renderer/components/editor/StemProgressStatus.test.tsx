// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { isMusicRequestTracked, trackMusicRequest } from "@/lib/music/music-request-tracker";
import { setStemProgress } from "@/lib/stems/stem-progress";
import { StemProgressStatus } from "./StemProgressStatus";

afterEach(() => {
  act(() => setStemProgress(null));
  vi.unstubAllGlobals();
});

it("shows how far a split has come and stops it", async () => {
  const cancel = vi.fn(async () => undefined);
  vi.stubGlobal("composer", { music: { cancel } });
  render(<StemProgressStatus />);
  expect(screen.queryByRole("button")).toBeNull();

  trackMusicRequest("split-1");
  act(() => setStemProgress({ requestId: "split-1", step: "audio", fraction: 0.587 }));
  expect(screen.getByText("Splitting stems · 58%")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Stop splitting" }));
  expect(isMusicRequestTracked("split-1")).toBe(false);
  expect(cancel).toHaveBeenCalledWith("split-1");
});
