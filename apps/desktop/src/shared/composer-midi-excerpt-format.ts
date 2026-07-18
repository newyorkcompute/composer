import type { MidiTrackExcerpt } from "@composer/desktop/shared/composer-planner-schema";

export function formatMidiExcerptForPrompt(excerpts: readonly MidiTrackExcerpt[]): string {
  if (excerpts.length === 0) {
    return "MIDI excerpt: none in scope";
  }

  const lines = excerpts.map((track) => {
    const header = `[${track.id}] ${track.name} (${track.scope})`;
    if (track.notes.length === 0) {
      return `${header}: (no notes)`;
    }
    const noteLines = track.notes
      .map(
        (n) =>
          `  {p:${n.pitch}, s:${n.startBeat}, d:${n.durationBeats}, v:${n.velocity}}`,
      )
      .join("\n");
    return `${header}:\n${noteLines}`;
  });

  return ["MIDI excerpt (symbolic beats, no audio):", ...lines].join("\n");
}
