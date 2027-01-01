"use client";

import type { CSSProperties } from "react";
import { Play, Square, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { usePartPlayer } from "@/hooks/usePartPlayer";
import { useProjectContent } from "@/hooks/useProjectStore";
import { findAttachedAudio } from "@/lib/agent/attached-audio";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { AudioClipWaveform } from "./AudioClipWaveform";

function formatLength(seconds: number): string {
  const whole = Math.max(1, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Audio that goes with a message, to listen to. Nothing once it is gone from the song. */
export function ChatAttachedAudio({
  clipId,
  onRemove,
}: {
  clipId: string;
  /** Missing once the message is sent. */
  onRemove?: () => void;
}) {
  const { project } = useProjectContent();
  const { playing, play, stop } = usePartPlayer();
  const attached = findAttachedAudio(project, clipId);
  if (!attached) return null;

  const { track, clip } = attached;
  const color = clip.color ?? resolveTrackAccentColor(track);
  const part = {
    startBeat: clip.startBeat,
    endBeat: clip.startBeat + clip.durationBeats,
    aloneTrackIds: [track.id],
  };
  return (
    <div
      data-slot="attached-audio"
      role="group"
      aria-label={clip.name}
      className="editor-chat-audio"
      style={{ "--clip-color": color } as CSSProperties}
    >
      <Button
        type="button"
        variant="secondary"
        size="icon-xs"
        aria-label={playing ? `Stop ${clip.name}` : `Play ${clip.name}`}
        onClick={() => (playing ? stop() : play(part))}
      >
        {playing ? <Square /> : <Play />}
      </Button>
      <span className="max-w-24 truncate text-xs font-medium">{clip.name}</span>
      <div className="editor-chat-audio-wave" aria-hidden>
        <AudioClipWaveform
          accentColor={color}
          assetPath={clip.assetPath}
          sourceOffsetBeats={clip.sourceOffsetBeats}
          reversedFromBeats={clip.reversedFromBeats}
          timing={clip.timing}
          durationBeats={clip.durationBeats}
          loopLengthBeats={clip.loopLengthBeats}
          tempoBpm={project.tempo}
          gain={clip.gain}
          alignment={clip.alignment}
        />
      </div>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {formatLength((clip.durationBeats * 60) / project.tempo)}
      </span>
      {onRemove && (
        <Button
          type="button"
          variant="quiet"
          size="icon-xs"
          aria-label={`Remove ${clip.name}`}
          onClick={onRemove}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
