/** Session lock so transport shortcuts and bounce cannot run during recording. */

type RecordStopHandler = () => void | Promise<void>;

let recordActive = false;
let recordStopHandler: RecordStopHandler | null = null;

export function setRecordActive(active: boolean): void {
  recordActive = active;
}

export function isRecordActive(): boolean {
  return recordActive;
}

export function setRecordStopHandler(handler: RecordStopHandler | null): void {
  recordStopHandler = handler;
}

export function requestRecordStop(): void {
  void recordStopHandler?.();
}
