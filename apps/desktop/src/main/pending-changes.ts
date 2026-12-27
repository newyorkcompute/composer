/** Long enough for a slow disk. A page that takes longer has most likely crashed. */
const RESPONSE_TIMEOUT_MS = 10_000;

/** Gets changes that the page has not autosaved yet into the project, before Composer leaves the song. */
export class PendingChanges {
  private saving: Promise<boolean> | null = null;
  private respond: (isInProject: boolean) => void = () => undefined;

  constructor(private readonly requestAutosave: () => void) {}

  /** Resolves to false if they are not in a project, so that the person has to decide. */
  save(): Promise<boolean> {
    this.saving ??= new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), RESPONSE_TIMEOUT_MS);
      this.respond = (isInProject) => {
        clearTimeout(timeout);
        resolve(isInProject);
      };
      this.requestAutosave();
    }).finally(() => {
      this.saving = null;
    });
    return this.saving;
  }

  settle(isInProject: boolean): void {
    this.respond(isInProject);
  }
}
