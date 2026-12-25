/** Lets a recording take the microphone from dictation, so that both never use it at once. */

let releaseMicrophone: (() => void) | null = null;

export function setDictationRelease(release: (() => void) | null): void {
  releaseMicrophone = release;
}

export function endDictation(): void {
  releaseMicrophone?.();
}
