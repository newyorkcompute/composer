// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { isMusicRequestTracked, trackMusicRequest } from "@/lib/music/music-request-tracker";
import { downloadStemModelInBackground } from "@/lib/stems/stem-model-download";
import { setStemProgress } from "@/lib/stems/stem-progress";
import { StemProgressStatus, StemSplitLabel } from "./StemProgressStatus";

afterEach(() => {
  act(() => setStemProgress({ split: null, download: null }));
  vi.unstubAllGlobals();
});

it("shows how far a split has come and stops it", async () => {
  const cancel = vi.fn(async () => undefined);
  vi.stubGlobal("composer", { music: { cancel } });
  render(<StemProgressStatus />);
  expect(screen.queryByRole("button")).toBeNull();

  trackMusicRequest("split-1");
  act(() => setStemProgress({ split: { requestId: "split-1", fraction: 0.587 } }));
  expect(screen.getByText("Splitting · 58%")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Stop splitting" }));
  expect(isMusicRequestTracked("split-1")).toBe(false);
  expect(cancel).toHaveBeenCalledWith("split-1");
});

it("shows the one-time download and stops it, but not as a step of the chat", async () => {
  const cancel = vi.fn(async () => undefined);
  let tell: (fraction: number) => void = () => undefined;
  const downloadModel = vi.fn(() => new Promise<null>(() => undefined));
  vi.stubGlobal("composer", {
    music: {
      cancel,
      downloadStemModel: downloadModel,
      onStemModelProgress: (listener: typeof tell) => {
        tell = listener;
        return () => undefined;
      },
    },
  });
  render(
    <>
      <StemProgressStatus />
      <div data-testid="chat">
        <StemSplitLabel />
      </div>
    </>,
  );
  downloadStemModelInBackground();
  downloadStemModelInBackground();
  expect(downloadModel).toHaveBeenCalledOnce();
  act(() => tell(0.42));
  expect(screen.getByTitle("One-time download of the stem model · 42%")).toBeTruthy();
  expect(screen.getByTestId("chat")).toBeEmptyDOMElement();
  await userEvent.click(screen.getByRole("button", { name: "Stop download" }));
  expect(cancel).toHaveBeenCalledOnce();
});
