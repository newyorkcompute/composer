import type { ScopedOverview } from "./scoped-overview-schema";
import { formatSongId, quoteSongText } from "./song-text";

export function formatBarRangeUi(startBar: number, endBar: number): string {
  return `bars ${startBar + 1}–${endBar} (startBar=${startBar}, endBar=${endBar})`;
}

function formatBeatRange(startBeat: number, endBeat: number): string {
  if (endBeat <= startBeat) {
    return `beats ${startBeat} (zero-width)`;
  }
  return `beats ${startBeat}–${endBeat}`;
}

export function formatScopedOverviewForPrompt(overview: ScopedOverview): string {
  const lines: string[] = ["Scoped overview:"];

  switch (overview.scopeKind) {
    case "barRange":
      lines.push(
        `Scope: bar-range selection (${overview.barRange ? formatBarRangeUi(overview.barRange.startBar, overview.barRange.endBar) : "unknown"})`,
      );
      break;
    case "clipSpan":
      lines.push("Scope: selected clip span(s)");
      if (overview.barRange) {
        lines.push(
          `  Clip span: ${formatBarRangeUi(overview.barRange.startBar, overview.barRange.endBar)}`,
        );
      }
      break;
    case "fullProject":
      lines.push("Scope: full project (no bar-range or clip selection)");
      break;
  }

  if (!overview.scopeHasOverlap) {
    lines.push("Selection overlap: none (selected clip and bar range do not intersect)");
  }

  if (overview.beatRange) {
    lines.push(
      `Effective beats: ${formatBeatRange(overview.beatRange.startBeat, overview.beatRange.endBeat)}`,
    );
  }

  if (overview.sectionSummaries.length > 0) {
    lines.push("Sections in scope:");
    for (const section of overview.sectionSummaries) {
      lines.push(
        `  - ${quoteSongText(section.name)} (${formatBarRangeUi(section.startBar, section.endBar)}, id=${formatSongId(section.sectionId)})`,
      );
    }
    if (overview.sectionSummariesTruncated) {
      lines.push("  (additional overlapping sections omitted)");
    }
  }

  if (overview.clipSummaries.length === 0) {
    lines.push("Clips in scope: none");
  } else {
    lines.push("Clips in scope:");
    for (const clip of overview.clipSummaries) {
      const selectedTag = clip.selected ? ", selected" : "";
      const overlapLabel = clip.scopeHasOverlap
        ? clip.overlapBarRange != null
          ? formatBarRangeUi(clip.overlapBarRange.startBar, clip.overlapBarRange.endBar)
          : formatBeatRange(clip.overlapStartBeat, clip.overlapEndBeat)
        : "no overlap";
      let line = `  - ${quoteSongText(clip.trackName)} · ${quoteSongText(clip.name)} (${clip.kind}${selectedTag}, id=${formatSongId(clip.clipId)}, track=${formatSongId(clip.trackId)}, clip ${formatBeatRange(clip.startBeat, clip.endBeat)}, overlap ${overlapLabel})`;
      if (clip.midiStats) {
        const stats = clip.midiStats;
        const pitch =
          stats.pitchMin != null && stats.pitchMax != null
            ? `pitch ${stats.pitchMin}–${stats.pitchMax}`
            : "no pitches";
        const velocity =
          stats.velocityMin != null && stats.velocityMax != null
            ? `velocity ${stats.velocityMin}–${stats.velocityMax} (avg ${stats.velocityAvg ?? "?"})`
            : "no velocities";
        line += `; MIDI: ${stats.noteCountInScope} note occurrences (${stats.selectedNoteCount} selected source notes), ${pitch}, ${velocity}`;
        if (stats.truncated) {
          line += " [stats truncated]";
        }
      }
      lines.push(line);
    }
    if (overview.clipSummariesTruncated) {
      lines.push("  (additional clips omitted)");
    }
  }

  return lines.join("\n");
}
