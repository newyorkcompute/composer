import type { MidiTrackExcerpt } from "@composer/desktop/shared/composer-planner-schema";

export interface FormatMidiExcerptOptions {
  tracksTruncated?: boolean;
  notesTruncated?: boolean;
}

export function formatMidiExcerptForPrompt(
  excerpts: readonly MidiTrackExcerpt[],
  options?: FormatMidiExcerptOptions,
): string {
  if (excerpts.length === 0) {
    const warnings: string[] = [];
    if (options?.tracksTruncated) {
      warnings.push("Some MIDI tracks were omitted from the excerpt (track cap).");
    }
    if (warnings.length > 0) {
      return ["MIDI excerpt: none in scope", ...warnings].join("\n");
    }
    return "MIDI excerpt: none in scope";
  }

  const lines = excerpts.map((track) => {
    const header = `[${track.id}] ${track.name} (${track.scope})`;
    if (track.notes.length === 0) {
      return `${header}: (no notes)`;
    }
    const countLabel =
      track.notesTruncated && track.totalNotesInScope != null
        ? ` (showing ${track.notes.length} of ${track.totalNotesInScope})`
        : "";
    const noteLines = track.notes
      .map(
        (n) =>
          `  {p:${n.pitch}, s:${n.startBeat}, d:${n.durationBeats}, v:${n.velocity}}`,
      )
      .join("\n");
    return `${header}${countLabel}:\n${noteLines}`;
  });

  const warnings: string[] = [];
  if (options?.tracksTruncated) {
    warnings.push("Some MIDI tracks were omitted from the excerpt (track cap).");
  }
  if (options?.notesTruncated) {
    warnings.push("Some notes were omitted from the excerpt (note cap).");
  }

  return [
    "MIDI excerpt (symbolic beats, no audio):",
    ...lines,
    ...warnings,
  ].join("\n");
}
