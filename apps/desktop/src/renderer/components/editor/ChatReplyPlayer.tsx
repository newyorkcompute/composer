"use client";

import { useState } from "react";
import { Play, Square } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { formatBars } from "@composer/song/format-bars";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useProjectContent } from "@/hooks/useProjectStore";
import { findWrittenPart } from "@/lib/agent/written-part";
import { audioEngine } from "@/lib/audio/audio-engine";
import type { HeardPart } from "@/lib/audio/heard-project";
import { isRecordActive } from "@/lib/audio/record-lock";

/** Plays what a reply wrote, with the song or alone, and jumps to its bars. */
export function ChatReplyPlayer({ clipIds }: { clipIds: readonly string[] }) {
  const { project } = useProjectContent();
  const { heardPart, hearPart } = useArrangementSession();
  const [ownPart, setOwnPart] = useState<HeardPart | null>(null);
  const written = findWrittenPart(project, clipIds);
  if (!written) return null;

  const { trackIds, bars, startBeat, endBeat } = written;
  const playing = heardPart !== null && heardPart === ownPart ? heardPart : null;
  const playButton = (label: string, aloneTrackIds: HeardPart["aloneTrackIds"]) => {
    const isPlaying = playing !== null && (playing.aloneTrackIds === null) === (aloneTrackIds === null);
    const toggle = () => {
      if (isPlaying) {
        audioEngine.stop();
        return;
      }
      const part = { startBeat, endBeat, aloneTrackIds };
      setOwnPart(part);
      void hearPart(part);
    };
    return (
      <Button type="button" variant="outline" size="xs" onClick={toggle}>
        {isPlaying ? <Square data-icon="inline-start" /> : <Play data-icon="inline-start" />}
        {isPlaying ? "Stop" : label}
      </Button>
    );
  };
  const hasOtherTracks = trackIds.length < project.tracks.length;

  return (
    <div role="group" aria-label="Listen to this part" className="flex flex-wrap items-center gap-1.5">
      {playButton("Play", null)}
      {hasOtherTracks && playButton("Play alone", trackIds)}
      <Button
        type="button"
        variant="quiet"
        size="xs"
        onClick={() => {
          if (!isRecordActive()) audioEngine.seek(startBeat);
        }}
      >
        Go to {formatBars(bars)}
      </Button>
    </div>
  );
}
