export type MidiDetailView = "piano-roll" | "score";

export const MIDI_DETAIL_VIEW_STORAGE_KEY = "composer.midiDetailView";

export function parseMidiDetailView(value: string | null): MidiDetailView {
  return value === "score" ? "score" : "piano-roll";
}

export function readStoredMidiDetailView(): MidiDetailView {
  if (typeof window === "undefined") return "piano-roll";
  try {
    return parseMidiDetailView(
      window.localStorage.getItem(MIDI_DETAIL_VIEW_STORAGE_KEY),
    );
  } catch {
    return "piano-roll";
  }
}

export function writeStoredMidiDetailView(view: MidiDetailView): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MIDI_DETAIL_VIEW_STORAGE_KEY, view);
  } catch {
    // Ignore quota / private-mode failures.
  }
}
