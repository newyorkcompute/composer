import { barBeats, parseTimeSignature } from "@composer/song/time-signature";
import type { AgentContextRef } from "./chat-request";
import { formatMidiExcerptForPrompt } from "./composer-midi-excerpt-format";
import { formatBarRangeUi, formatScopedOverviewForPrompt } from "./format-scoped-overview";
import type { ComposerProjectContext } from "./project-context-schema";
import { formatSongId, quoteSongText } from "./song-text";

function formatSelectionScope(context: ComposerProjectContext): string {
  const overview = context.scopedOverview;
  switch (overview.scopeKind) {
    case "barRange":
      return overview.barRange
        ? formatBarRangeUi(overview.barRange.startBar, overview.barRange.endBar)
        : "bar-range selection";
    case "clipSpan":
      return overview.barRange
        ? `no bars, only clips in ${formatBarRangeUi(overview.barRange.startBar, overview.barRange.endBar)}`
        : "no bars, only clips";
    case "fullProject":
      return "full project (no bar-range or clip selection)";
  }
}

function heardTakesText(ref: Extract<AgentContextRef, { kind: "audioClip" }>): string {
  return ref.combinedTakes
    ? `parts of takes ${ref.combinedTakes.join(", ")}`
    : `take ${ref.playingTake}`;
}

export function formatContextRef(ref: AgentContextRef): string {
  switch (ref.kind) {
    case "track": {
      const range =
        ref.scopeBarRange != null
          ? `, scope ${formatBarRangeUi(ref.scopeBarRange.startBar, ref.scopeBarRange.endBar)}`
          : "";
      return `- Track ${quoteSongText(ref.name)} (${ref.trackKind}, id=${formatSongId(ref.trackId)}${range})`;
    }
    case "section":
      return `- Section ${quoteSongText(ref.name)} (${formatBarRangeUi(ref.startBar, ref.endBar)}, id=${formatSongId(ref.sectionId)})`;
    case "barRange": {
      const sectionNames =
        ref.sectionNames && ref.sectionNames.length > 0
          ? `, sections: ${ref.sectionNames.map(quoteSongText).join(", ")}`
          : "";
      const beats =
        ref.startBeat != null && ref.endBeat != null
          ? `, beats ${ref.startBeat}–${ref.endBeat}`
          : "";
      return `- Bar range ${formatBarRangeUi(ref.startBar, ref.endBar)}${beats}${sectionNames}`;
    }
    case "audioClip": {
      const range = formatBeatScope(ref.scopeStartBeat, ref.scopeEndBeat, ref.scopeBarRange, ref.scopeHasOverlap);
      return `- Audio clip ${quoteSongText(ref.name)} on track ${quoteSongText(ref.trackName)} (id=${formatSongId(ref.clipId)}, track=${formatSongId(ref.trackId)}, clip beats ${ref.clipStartBeat}–${ref.clipEndBeat}${range})${
        ref.takeNumbers ? `, playing ${heardTakesText(ref)} of takes ${ref.takeNumbers.join(", ")}` : ""
      }${
        ref.generationPrompt ? ` originally generated from prompt: ${quoteSongText(ref.generationPrompt)}` : ""
      }${ref.lyrics ? `, sung lyrics: ${quoteSongText(ref.lyrics)}` : ""}`;
    }
    case "midiClip": {
      const range = formatBeatScope(ref.scopeStartBeat, ref.scopeEndBeat, ref.scopeBarRange, ref.scopeHasOverlap);
      const noteStats =
        ref.noteCountInScope != null
          ? `, ${ref.noteCountInScope} note occurrences (${ref.selectedNoteCount ?? 0} selected source notes)`
          : "";
      return `- MIDI clip ${quoteSongText(ref.name)} on track ${quoteSongText(ref.trackName)} (id=${formatSongId(ref.clipId)}, track=${formatSongId(ref.trackId)}, clip beats ${ref.clipStartBeat}–${ref.clipEndBeat}${range}${noteStats})`;
    }
  }
}

function formatBeatScope(
  scopeStartBeat: number,
  scopeEndBeat: number,
  scopeBarRange: { startBar: number; endBar: number } | undefined,
  scopeHasOverlap: boolean | undefined,
): string {
  if (scopeHasOverlap === false) {
    const barPart =
      scopeBarRange != null
        ? `, requested ${formatBarRangeUi(scopeBarRange.startBar, scopeBarRange.endBar)}`
        : "";
    return `, effective scope: no overlap${barPart}`;
  }
  const barPart =
    scopeBarRange != null
      ? `, scope ${formatBarRangeUi(scopeBarRange.startBar, scopeBarRange.endBar)}`
      : "";
  const beatPart =
    scopeEndBeat > scopeStartBeat
      ? `, effective beats ${scopeStartBeat}–${scopeEndBeat}`
      : `, effective beats ${scopeStartBeat} (zero-width)`;
  return `${beatPart}${barPart}`;
}

/** The timeline often goes on long after the music ends. */
function formatLength(lengthBars: number, music: ComposerProjectContext["musicBarRange"]): string {
  return `Length: ${lengthBars} bars, ${music ? `with music in ${formatBarRangeUi(music.startBar, music.endBar)}` : "all empty"}`;
}

/** The bar it is in, and the exact place as the tools take it. */
function formatPlayhead(playheadBeat: number, beatsPerBar: number): string {
  // Playback stops a hair before or after a bar line.
  const beat = Number(playheadBeat.toFixed(3));
  const bar = Math.floor(beat / beatsPerBar);
  const exact = Number((beat / beatsPerBar).toFixed(4));
  return `Playhead: in bar ${bar + 1} as the user sees it, ${Number((beat - bar * beatsPerBar).toFixed(3))} beats after it starts (timeline beat ${beat}, 0-based bar ${exact})`;
}

export function formatProjectContext(
  context: ComposerProjectContext,
  contextRefs: AgentContextRef[] | undefined,
): string {
  const scope = formatSelectionScope(context);
  const timeSignature = parseTimeSignature(context.timeSignature);
  const selectedTracks =
    context.selectedTrackIds.length > 0
      ? context.selectedTrackIds
          .map((id) => quoteSongText(context.tracks.find((t) => t.id === id)?.name ?? id))
          .join(", ")
      : "none";
  const trackLines = context.tracks
    .map((t) => `- ${quoteSongText(t.name)} (${t.kind}, ${t.clipCount} clips, id=${formatSongId(t.id)})`)
    .join("\n");

  const lines = [
    `Current project snapshot (scope fingerprint=${formatSongId(context.scopeFingerprint)}; prior tool outputs with a different fingerprint are stale—call getProjectOverview / getMidiNotes again before surgical edits):`,
    `Project: ${quoteSongText(context.name)}`,
    `Tempo: ${context.tempo} BPM`,
    `Time signature: ${context.timeSignature}`,
    `Key/scale: ${context.key} ${context.scale}`,
    ...(context.lengthBars === undefined ? [] : [formatLength(context.lengthBars, context.musicBarRange)]),
    `Selection scope: ${scope}`,
    `Selected tracks: ${selectedTracks}${context.selectedTracksTruncated ? " (truncated)" : ""}`,
    ...(context.playheadBeat === undefined || !timeSignature
      ? []
      : [formatPlayhead(context.playheadBeat, barBeats(timeSignature))]),
    ...(context.tracks.length > 0
      ? [`Tracks${context.tracksTruncated ? " (truncated)" : ""}:`, trackLines]
      : ["Tracks: none yet. Tools that add audio create their own track."]),
    ...(context.plugins ? [`Plugins that can play MIDI tracks: [${context.plugins.map(quoteSongText).join(",")}]`] : []),
    ...(context.effectPlugins
      ? [`Effect plugins that mixTracks can add: [${context.effectPlugins.map(quoteSongText).join(",")}]`]
      : []),
    "",
    formatScopedOverviewForPrompt(context.scopedOverview),
    "",
    formatMidiExcerptForPrompt(context.midiExcerpt, {
      tracksTruncated: context.midiExcerptTracksTruncated,
      notesTruncated: context.midiExcerptNotesTruncated,
    }),
  ];

  if (contextRefs?.length === 0) {
    lines.push(
      "",
      "The user wrote this message with nothing selected. What is selected above came later, so don't limit the request to it.",
    );
  }
  if (contextRefs && contextRefs.length > 0) {
    lines.push("", "Selected or attached when the user wrote this message. A place that they name comes first:");
    lines.push(...contextRefs.map(formatContextRef));
  }

  return lines.join("\n");
}

/** Documented upper bound for serialized per-turn project context (UTF-8 bytes). */
export const MAX_SERIALIZED_PROJECT_CONTEXT_BYTES = 96_000;

export function assertSerializedContextWithinBound(
  context: ComposerProjectContext,
): void {
  const serialized = JSON.stringify(context);
  const byteLength = new TextEncoder().encode(serialized).length;
  if (byteLength > MAX_SERIALIZED_PROJECT_CONTEXT_BYTES) {
    throw new Error(
      `Project context exceeds ${MAX_SERIALIZED_PROJECT_CONTEXT_BYTES} bytes (${byteLength}).`,
    );
  }
}
