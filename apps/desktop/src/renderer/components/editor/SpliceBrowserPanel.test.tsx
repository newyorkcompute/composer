// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SPLICE_SOUND_MIME, type SpliceSearchRequest } from "../../../shared/splice";
import { SpliceBrowserPanel } from "./SpliceBrowserPanel";

const loop = {
  id: "acceda74-af55-443a-ae22-5b56172fca3e",
  name: "Dusty_Top.wav",
  kind: "loop" as const,
  pack: "Traktrain",
  bpm: 90,
  key: null,
  durationSeconds: 10.7,
  page: "https://splice.com/sounds/sample/abc/dusty-top-wav",
};
const kick = { ...loop, id: "1468de56-1017-408b-933b-60ea5b024f3e", name: "Kick.wav" };

describe("SpliceBrowserPanel", () => {
  const splice = {
    status: vi.fn(),
    connect: vi.fn(),
    cancelConnect: vi.fn(),
    disconnect: vi.fn(),
    search: vi.fn(),
    openPage: vi.fn(),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    splice.status.mockResolvedValue({ connected: true });
    splice.openPage.mockResolvedValue(undefined);
    splice.search.mockImplementation(async ({ page }: SpliceSearchRequest) => ({
      sounds: page === 1 ? [loop] : [loop, kick],
      total: 2,
      hasMore: page === 1,
    }));
    Object.defineProperty(window, "composer", { configurable: true, value: { splice } });
  });

  const searchFor = async (query: string) => {
    const user = userEvent.setup();
    render(<SpliceBrowserPanel active />);
    await user.type(await screen.findByRole("textbox", { name: "Search Splice" }), `${query}{Enter}`);
    await screen.findByText(loop.name);
    return user;
  };

  it("connects, and says why when it could not", async () => {
    const user = userEvent.setup();
    splice.status.mockResolvedValue({ connected: false });
    splice.connect.mockRejectedValueOnce(new Error("Splice did not sign you in."));
    render(<SpliceBrowserPanel active />);

    await user.click(await screen.findByRole("button", { name: "Connect Splice" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Splice did not sign you in.");

    splice.connect.mockResolvedValueOnce({ connected: true });
    await user.click(screen.getByRole("button", { name: "Connect Splice" }));
    expect(await screen.findByRole("textbox", { name: "Search Splice" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("searches, filters and adds the next page without repeats", async () => {
    const user = await searchFor("dusty drums");
    expect(screen.getByText("90 BPM · 10.7 s · Traktrain")).toBeVisible();

    await user.click(screen.getByRole("radio", { name: "Loops" }));
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    await screen.findByText(kick.name);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(splice.search.mock.calls.map(([request]) => request)).toEqual([
      { query: "dusty drums", kind: undefined, page: 1 },
      { query: "dusty drums", kind: "loop", page: 1 },
      { query: "dusty drums", kind: "loop", page: 2 },
    ]);
  });

  it("starts from an example search, and offers a way on when nothing matches", async () => {
    const user = userEvent.setup();
    const nothing = { sounds: [], total: 0, hasMore: false };
    render(<SpliceBrowserPanel active />);
    await user.click(await screen.findByRole("button", { name: "Vinyl crackle" }));
    await screen.findByText(loop.name);
    const box = screen.getByRole("textbox", { name: "Search Splice" });
    expect(box).toHaveValue("Vinyl crackle");
    expect(box).toHaveFocus();

    splice.search.mockResolvedValueOnce(nothing);
    await user.click(screen.getByRole("radio", { name: "One-shots" }));
    expect(await screen.findByText("No one-shots match “Vinyl crackle”")).toBeVisible();

    splice.search.mockResolvedValueOnce(nothing);
    await user.click(screen.getByRole("button", { name: "Search all sounds" }));
    expect(await screen.findByText("No sounds match “Vinyl crackle”")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Airy female vocal" }));
    await screen.findByText(loop.name);
    expect(splice.search.mock.calls.map(([request]) => request)).toEqual([
      { query: "Vinyl crackle", page: 1 },
      { query: "Vinyl crackle", kind: "one-shot", page: 1 },
      { query: "Vinyl crackle", page: 1 },
      { query: "Airy female vocal", page: 1 },
    ]);
  });

  it("asks for the same page again after it could not be loaded", async () => {
    const user = await searchFor("drums");
    splice.search.mockRejectedValueOnce(new Error("Splice did not answer."));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await screen.findByRole("alert");
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    await screen.findByText(kick.name);
    expect(splice.search.mock.calls.map(([request]) => request.page)).toEqual([1, 2, 2]);
  });

  it("drags a sound with what a download needs, and opens its page to listen", async () => {
    const user = await searchFor("drums");
    const setData = vi.fn();
    fireEvent.dragStart(screen.getByRole("listitem"), { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledExactlyOnceWith(
      SPLICE_SOUND_MIME,
      JSON.stringify({ id: loop.id, name: loop.name }),
    );

    await user.click(screen.getByRole("button", { name: `Listen to ${loop.name} on Splice` }));
    expect(splice.openPage).toHaveBeenCalledExactlyOnceWith(loop.page);
  });

  it("asks to connect again when Splice ended the sign-in", async () => {
    const user = await searchFor("drums");
    splice.search.mockRejectedValueOnce(new Error("Splice signed you out."));
    splice.status.mockResolvedValue({ connected: false });
    await user.click(screen.getByRole("radio", { name: "One-shots" }));
    expect(await screen.findByRole("button", { name: "Connect Splice" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("Splice signed you out.");
  });
});
