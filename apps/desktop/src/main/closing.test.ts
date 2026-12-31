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
  const discardChanges = vi.fn(async () => undefined);
  const { window, send } = fakeProjectWindow(
    { projectService: { promptClose, promptPreviewClose, discardChanges } },
    { state: { projectContentDirty: true }, pendingChanges: { save: async () => isInProject } },
  );
  return { window, send, promptClose, promptPreviewClose, discardChanges };
}

function setUp(...windows: ProjectWindow[]) {
  const quit = vi.fn();
  const closing = new Closing(() => windows, quit);
  const event = { preventDefault: vi.fn() };
  return { closing, quit, event };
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
