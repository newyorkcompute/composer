import { describe, expect, it, vi } from "vitest";

import { IPC_CHANNELS } from "../shared/ipc";
import { fakeProjectWindow } from "../test/ipc-handlers";
import { Closing } from "./closing";
import type { ProjectWindow } from "./project-window";

type Choice = "save" | "discard" | "cancel";

/** An unsaved song whose person answers the question about it with `choice`. */
function unsavedWindow(choice: Choice, { isInProject = false } = {}) {
  const promptClose = vi.fn(async () => choice);
  const promptPreviewClose = vi.fn(async () => undefined);
  const promptMusicClose = vi.fn(async () => true);
  const discardChanges = vi.fn(async () => undefined);
  const { window, send } = fakeProjectWindow(
    { projectService: { promptClose, promptPreviewClose, promptMusicClose, discardChanges } },
    { state: { projectContentDirty: true }, pendingChanges: { save: async () => isInProject } },
  );
  return { window, send, promptClose, promptPreviewClose, promptMusicClose, discardChanges };
}

function setUp(...windows: ProjectWindow[]) {
  const quit = vi.fn();
  const onStay = vi.fn();
  const closing = new Closing(() => windows, quit, onStay);
  const event = { preventDefault: vi.fn() };
  return { closing, quit, onStay, event };
}

const pageAsked = (send: ReturnType<typeof vi.fn>) =>
  vi.waitFor(() => expect(send).toHaveBeenCalledWith(IPC_CHANNELS.requestSaveBeforeClose));

describe("closing one window", () => {
  it("asks only about its own song", async () => {
    const closed = unsavedWindow("discard");
    const other = unsavedWindow("cancel");
    const { closing, event } = setUp(closed.window, other.window);

    closing.handleClose(event, closed.window);
    await vi.waitFor(() => expect(closed.window.browserWindow.close).toHaveBeenCalledOnce());

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(closed.discardChanges).toHaveBeenCalledOnce();
    expect(other.promptClose).not.toHaveBeenCalled();
    expect(other.window.state).toMatchObject({ forceClose: false, projectContentDirty: true });
  });

  it("closes without a question when the project already has the changes", async () => {
    const { window, promptClose } = unsavedWindow("cancel", { isInProject: true });
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(window.browserWindow.close).toHaveBeenCalledOnce());
    expect(promptClose).not.toHaveBeenCalled();
  });

  it("stays open when the save that the person chose fails", async () => {
    const { window, send } = unsavedWindow("save");
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await pageAsked(send);
    window.saveBeforeClose.settle(false);
    await new Promise((resolve) => setTimeout(resolve));
    expect(window.browserWindow.close).not.toHaveBeenCalled();
    expect(window.state.forceClose).toBe(false);
  });

  it("asks once when closed twice, and again when the page never answers", async () => {
    const { window, send, promptClose } = unsavedWindow("save");
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    closing.handleClose(event, window);
    await pageAsked(send);
    expect(promptClose).toHaveBeenCalledOnce();

    promptClose.mockResolvedValue("discard");
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(window.browserWindow.close).toHaveBeenCalled());
    expect(promptClose).toHaveBeenCalledTimes(2);
  });

  it("stays open for a suggestion that is neither kept nor rejected", async () => {
    const { window, promptPreviewClose } = unsavedWindow("discard");
    window.state.previewActive = true;
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptPreviewClose).toHaveBeenCalledOnce());
    expect(window.browserWindow.close).not.toHaveBeenCalled();
  });
});

describe("closing while music is being made", () => {
  it("stays open when its person keeps waiting", async () => {
    const { window, promptMusicClose, promptClose } = unsavedWindow("discard", { isInProject: true });
    window.musicRequests.add("song");
    promptMusicClose.mockResolvedValue(false);
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptMusicClose).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve));
    expect(window.browserWindow.close).not.toHaveBeenCalled();
    expect(promptClose).not.toHaveBeenCalled();

    // The next try asks again.
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptMusicClose).toHaveBeenCalledTimes(2));
  });

  it("closes a song without changes after one question", async () => {
    const { window, promptMusicClose, promptClose } = unsavedWindow("cancel");
    window.state.projectContentDirty = false;
    window.musicRequests.add("song");
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(window.browserWindow.close).toHaveBeenCalledOnce());
    expect(promptMusicClose).toHaveBeenCalledOnce();
    expect(promptClose).not.toHaveBeenCalled();
  });

  it("still asks about unsaved changes", async () => {
    const { window, promptMusicClose, promptClose } = unsavedWindow("cancel");
    window.musicRequests.add("song");
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptClose).toHaveBeenCalledOnce());
    expect(promptMusicClose).toHaveBeenCalledOnce();
    expect(window.browserWindow.close).not.toHaveBeenCalled();
  });

  it("doesn't throw away music that arrived while the question was open", async () => {
    const { window, promptMusicClose, promptPreviewClose } = unsavedWindow("discard");
    window.musicRequests.add("song");
    promptMusicClose.mockImplementation(async () => {
      window.musicRequests.clear();
      window.state.previewActive = true;
      return true;
    });
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptPreviewClose).toHaveBeenCalledOnce());
    expect(window.browserWindow.close).not.toHaveBeenCalled();
  });

  it("asks about music that starts while the person answers about the song", async () => {
    const { window, promptMusicClose, promptClose } = unsavedWindow("discard");
    promptClose.mockImplementation(async () => {
      window.musicRequests.add("song");
      return "discard";
    });
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(window.browserWindow.close).toHaveBeenCalledOnce());
    expect(promptMusicClose).toHaveBeenCalledOnce();
    expect(promptClose).toHaveBeenCalledOnce();
  });

  it("asks again about music that starts after the answer, and calls no unchanged song changed", async () => {
    const making = unsavedWindow("discard");
    making.window.state.projectContentDirty = false;
    making.window.musicRequests.add("first");
    const other = unsavedWindow("cancel");
    other.promptClose.mockImplementationOnce(async () => {
      making.window.musicRequests.add("second");
      return "discard";
    });
    making.promptMusicClose.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { closing, quit, onStay, event } = setUp(making.window, other.window);
    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(closing.quitting).toBe(false));
    expect(onStay).toHaveBeenCalledOnce();
    expect(making.promptMusicClose).toHaveBeenCalledTimes(2);
    expect(quit).not.toHaveBeenCalled();
    expect(making.window.state.projectContentDirty).toBe(false);
  });

  it("doesn't throw away music that arrives after the person discarded their changes", async () => {
    const { window, promptMusicClose, promptPreviewClose, promptClose } = unsavedWindow("discard");
    promptClose.mockImplementation(async () => {
      window.musicRequests.add("song");
      return "discard";
    });
    promptMusicClose.mockImplementation(async () => {
      window.musicRequests.clear();
      window.state.previewActive = true;
      return true;
    });
    const { closing, event } = setUp(window);
    closing.handleClose(event, window);
    await vi.waitFor(() => expect(promptPreviewClose).toHaveBeenCalledOnce());
    expect(window.browserWindow.close).not.toHaveBeenCalled();
  });

  it("asks about music that starts between closing and quitting", async () => {
    const { window, promptMusicClose } = unsavedWindow("discard");
    window.state.projectContentDirty = false;
    window.musicRequests.add("first");
    let answer = (_isGivenUp: boolean): void => undefined;
    promptMusicClose
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValue(false);
    const { closing, quit, event } = setUp(window);
    closing.handleClose(event, window);
    window.musicRequests.add("second");
    closing.handleBeforeQuit(event);
    answer(true);
    await vi.waitFor(() => expect(closing.quitting).toBe(false));
    expect(promptMusicClose).toHaveBeenCalledTimes(2);
    expect(quit).not.toHaveBeenCalled();
    expect(window.state.forceClose).toBe(false);
  });

  it("asks before quitting too", async () => {
    const making = unsavedWindow("discard");
    making.window.state.projectContentDirty = false;
    making.window.musicRequests.add("song");
    making.promptMusicClose.mockResolvedValue(false);
    const { closing, quit, event } = setUp(making.window);
    closing.handleBeforeQuit(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(closing.quitting).toBe(false));
    expect(quit).not.toHaveBeenCalled();
  });
});

describe("quitting", () => {
  it("asks about each song before it quits", async () => {
    const first = unsavedWindow("discard");
    const second = unsavedWindow("save");
    const { closing, quit, event } = setUp(first.window, second.window);

    closing.handleBeforeQuit(event);
    await pageAsked(second.send);
    // Until the last answer, the person can still cancel and keep the first song.
    expect(first.discardChanges).not.toHaveBeenCalled();
    second.window.saveBeforeClose.settle(true);

    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(first.discardChanges).toHaveBeenCalledOnce();
    expect(second.discardChanges).not.toHaveBeenCalled();
    expect(closing.quitting).toBe("quit");
    event.preventDefault.mockClear();
    closing.handleBeforeQuit(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("keeps every window and all changes when one is cancelled", async () => {
    const windows = [
      unsavedWindow("discard"),
      unsavedWindow("cancel", { isInProject: true }),
      unsavedWindow("cancel"),
    ];
    const { closing, quit, event } = setUp(...windows.map(({ window }) => window));

    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(closing.quitting).toBe(false));

    expect(quit).not.toHaveBeenCalled();
    for (const { window, discardChanges } of windows) {
      expect(discardChanges).not.toHaveBeenCalled();
      expect(window.state).toMatchObject({ forceClose: false, projectContentDirty: true });
    }
  });

  it("asks about a song that changed while another was being answered for", async () => {
    const first = unsavedWindow("discard");
    const second = unsavedWindow("discard");
    second.window.state.projectContentDirty = false;
    first.promptClose.mockImplementation(async () => {
      second.window.state.projectContentDirty = true;
      return "discard";
    });
    const { closing, quit, event } = setUp(first.window, second.window);
    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(second.promptClose).toHaveBeenCalledOnce();
  });

  it("goes on with the same questions when quit twice", async () => {
    const first = unsavedWindow("discard");
    const second = unsavedWindow("cancel");
    let answer = (_choice: Choice): void => undefined;
    second.promptClose.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { closing, quit, event } = setUp(first.window, second.window);

    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(second.promptClose).toHaveBeenCalledOnce());
    closing.handleBeforeQuit(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(2);
    answer("cancel");
    await vi.waitFor(() => expect(closing.quitting).toBe(false));

    expect(first.promptClose).toHaveBeenCalledOnce();
    expect(first.discardChanges).not.toHaveBeenCalled();
    expect(quit).not.toHaveBeenCalled();
  });

  it("starts over when a page never answers", async () => {
    const { window, send } = unsavedWindow("save");
    const { closing, quit, event } = setUp(window);
    closing.quitting = "update";
    closing.handleBeforeQuit(event);
    await pageAsked(send);
    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(window.state.forceClose).toBe(false);
    expect(closing.quitting).toBe("update");
  });

  it("hides every window before it deletes what was discarded", async () => {
    const first = unsavedWindow("discard");
    const second = unsavedWindow("discard");
    second.window.state.projectContentDirty = false;
    first.discardChanges.mockImplementation(async () => {
      expect(first.window.hide).toHaveBeenCalled();
      expect(second.window.hide).toHaveBeenCalled();
      return undefined;
    });
    const { closing, quit, event } = setUp(first.window, second.window);
    closing.handleBeforeQuit(event);
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(first.discardChanges).toHaveBeenCalledOnce();
  });

  it("keeps the reason for quitting", () => {
    const { closing, event } = setUp();
    closing.quitting = "update";
    closing.handleBeforeQuit(event);
    expect(closing.quitting).toBe("update");
  });
});
