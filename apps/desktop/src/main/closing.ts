import type { ProjectWindow } from "./project-window";

/** `withoutMusic` holds the requests for music that the question was about, and not those that came later. */
type Outcome = "saved" | "discard" | "cancel" | { withoutMusic: readonly string[] };

interface PreventableEvent {
  preventDefault(): void;
}

function canClose({ state, musicRequests }: ProjectWindow): boolean {
  return (
    state.forceClose ||
    (!state.projectContentDirty && !state.previewActive && musicRequests.size === 0)
  );
}

/** Makes sure that no window closes with changes, or music in the making, that its person has neither saved nor given up. */
export class Closing {
  /** Set while Composer is quitting, for good, to start an update or to move to the Applications folder. */
  quitting: false | "quit" | "update" | "move" = false;
  private quitQuestions: Promise<unknown> | null = null;
  private readonly settling = new Map<ProjectWindow, Promise<Outcome>>();

  constructor(
    private readonly allWindows: () => readonly ProjectWindow[],
    private readonly quit: () => void,
    /** Someone cancelled a quit, so Composer stays open. */
    private readonly onStay: () => void,
  ) {}

  handleClose(event: PreventableEvent, window: ProjectWindow): void {
    if (canClose(window)) return;
    event.preventDefault();
    void this.close(
      () => [window],
      () => {
        if (!window.isClosed) window.browserWindow.close();
      },
    );
  }

  /** Asks about every song before the first window closes, so that Cancel leaves them all open. */
  handleBeforeQuit(event: PreventableEvent): void {
    this.quitting ||= "quit";
    if (this.allWindows().every(canClose)) return;
    event.preventDefault();
    if (!this.quitQuestions) return this.askBeforeQuit();
    // The questions are still open, and go on. Only a page that never answers makes them start over.
    const stuck = this.allWindows().find(({ saveBeforeClose }) => saveBeforeClose.isWaiting);
    if (!stuck) return;
    const reason = this.quitting;
    void this.quitQuestions.then(() => {
      this.quitting = reason;
      this.quit();
    });
    stuck.saveBeforeClose.settle(false);
  }

  private askBeforeQuit(): void {
    this.quitQuestions = this.close(this.allWindows, this.quit).then((isClosing) => {
      this.quitQuestions = null;
      if (isClosing) return;
      this.quitting = false;
      this.onStay();
    });
  }

  private async close(
    getWindows: () => readonly ProjectWindow[],
    finish: () => void,
  ): Promise<boolean> {
    const saved = new Set<ProjectWindow>();
    const discarded = new Set<ProjectWindow>();
    /** The requests for music that their person closes the window without. A later one is a new question. */
    const givenUpMusic = new Set<string>();
    const losesMusic = ({ musicRequests }: ProjectWindow) =>
      [...musicRequests].some((requestId) => !givenUpMusic.has(requestId));
    const findUnsettled = () =>
      getWindows().find(
        (window) =>
          !window.isClosed &&
          !window.state.forceClose &&
          (losesMusic(window) ||
            window.state.previewActive ||
            (window.state.projectContentDirty && !discarded.has(window))),
      );
    // Another song can change while the person answers for this one.
    for (let window = findUnsettled(); window; window = findUnsettled()) {
      const outcome = await this.settle(window, losesMusic(window));
      if (outcome === "cancel") {
        // Songs that stay open may have changed since, and only the page knows. Saving again is harmless.
        for (const { state } of saved) state.projectContentDirty = true;
        return false;
      }
      if (typeof outcome === "object") {
        for (const requestId of outcome.withoutMusic) givenUpMusic.add(requestId);
      } else if (outcome === "discard") {
        discarded.add(window);
      } else {
        window.state.projectContentDirty = false;
        saved.add(window);
      }
    }
    // Nothing can change in a hidden window while the discarded files are deleted.
    for (const window of getWindows()) window.hide();
    for (const { services } of discarded) {
      await services.projectService.discardChanges().catch(console.error);
    }
    for (const { state } of getWindows()) state.forceClose = true;
    finish();
    return true;
  }

  /** Closing a window twice asks only once. */
  private async settle(window: ProjectWindow, losesMusic: boolean): Promise<Outcome> {
    // The page may never answer, if it crashed. Trying again must still be possible.
    if (window.saveBeforeClose.isWaiting) {
      window.saveBeforeClose.settle(false);
      await this.settling.get(window);
    }
    const current = this.settling.get(window) ?? this.ask(window, losesMusic);
    this.settling.set(window, current);
    try {
      return await current;
    } finally {
      if (this.settling.get(window) === current) this.settling.delete(window);
    }
  }

  private async ask(window: ProjectWindow, losesMusic: boolean): Promise<Outcome> {
    const { browserWindow, services, state } = window;
    if (state.previewActive) {
      window.show();
      await services.projectService.promptPreviewClose(browserWindow);
      return "cancel";
    }
    if (losesMusic) {
      const withoutMusic = [...window.musicRequests];
      window.show();
      const isGivenUp = await services.projectService.promptMusicClose(browserWindow);
      return isGivenUp ? { withoutMusic } : "cancel";
    }
    if (await window.pendingChanges.save()) return "saved";
    if (window.isClosed) return "saved";
    window.show();
    const choice = await services.projectService.promptClose(browserWindow);
    if (choice !== "save") return choice;
    return (await window.saveBeforeClose.request()) ? "saved" : "cancel";
  }
}
