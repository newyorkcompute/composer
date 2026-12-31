/** Long enough for a slow disk. A page that takes longer has most likely crashed. */
const RESPONSE_TIMEOUT_MS = 10_000;

/** Gets changes that the page has not autosaved yet into the project, before Composer leaves the song. */
export class PendingChanges {
  private saving: Promise<boolean> | null = null;
  private requestId = 0;
  private respond: (isInProject: boolean) => void = () => undefined;

  constructor(private readonly requestAutosave: (requestId: number) => void) {}

  /** Resolves to false if they are not in a project, so that the person has to decide. */
  save(): Promise<boolean> {
    this.saving ??= new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), RESPONSE_TIMEOUT_MS);
      this.respond = (isInProject) => {
        clearTimeout(timeout);
        resolve(isInProject);
      };
      this.requestId += 1;
      this.requestAutosave(this.requestId);
    }).finally(() => {
      this.saving = null;
    });
    return this.saving;
  }

  /** An answer that comes after its request was given up says nothing about later changes. */
  settle(requestId: number, isInProject: boolean): void {
    if (requestId === this.requestId) this.respond(isInProject);
  }
}

/** A question to the page that has no time limit, because the person may have to answer it. */
export class PageAnswer {
  private respond: ((isYes: boolean) => void) | null = null;

  constructor(private readonly ask: () => void) {}

  get isWaiting(): boolean {
    return this.respond !== null;
  }

  request(): Promise<boolean> {
    return new Promise((resolve) => {
      this.respond = resolve;
      this.ask();
    });
  }

  settle(isYes: boolean): void {
    this.respond?.(isYes);
    this.respond = null;
  }
}
