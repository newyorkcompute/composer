"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { usePreviewActions } from "@/hooks/PreviewActionsProvider";
import { useProjectStore } from "@/hooks/useProjectStore";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { activeTakeFit, clipTakes, selectClipTake, type AudioClip, type ClipTake } from "@/lib/project";

interface AudioEditorTakesProps {
  clip: AudioClip;
  canEdit: boolean;
  onTryAgain?: () => void;
}

export function AudioEditorTakes({
  clip,
  canEdit,
  onTryAgain,
}: AudioEditorTakesProps) {
  const { dispatch } = useProjectStore();
  const { controlsDisabled } = usePreviewActions();
  const takes = clipTakes(clip);
  const playing = activeTakeFit(clip).number;
  const hasChoice = takes.length > 1;

  // Loaded ahead of time, so switching is instant while the song plays. The takes
  // next to the playing one come first, in case they do not all fit in memory.
  useEffect(() => {
    const distance = (take: ClipTake) => Math.abs(take.number - playing);
    playbackEngine.preloadTakes(
      [...(clip.otherTakes ?? [])]
        .sort((a, b) => distance(a) - distance(b))
        .map(({ number }) => selectClipTake(clip, number)),
    );
  }, [clip, playing]);
  useEffect(() => () => playbackEngine.preloadTakes([]), []);

  if (!canEdit || (!hasChoice && !clip.generationMetadata)) return null;

  const remove = (takeNumbers: number[]) =>
    dispatch({ type: "REMOVE_CLIP_TAKES", clipId: clip.id, takeNumbers });

  return (
    <section className="editor-audio-editor-takes" aria-label="Takes">
      {hasChoice && (
        <>
          <h3>Takes</h3>
          <div role="group" aria-label="Play take">
            {takes.map(({ number, generationMetadata }) => (
              <Button
                key={number}
                type="button"
                size="xs"
                variant={number === playing ? "default" : "secondary"}
                aria-label={`Take ${number}`}
                aria-pressed={number === playing}
                title={generationMetadata?.prompt ?? "Original audio"}
                onClick={() =>
                  dispatch({
                    type: "SELECT_CLIP_TAKE",
                    clipId: clip.id,
                    takeNumber: number,
                  })
                }
              >
                {number}
              </Button>
            ))}
          </div>
        </>
      )}
      <div>
        {clip.generationMetadata && onTryAgain && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            // One request at a time. A queued one could land on another clip.
            disabled={controlsDisabled}
            onClick={onTryAgain}
          >
            Try again
          </Button>
        )}
        {hasChoice && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => remove([playing])}
            >
              Remove take {playing}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                remove(
                  takes
                    .map(({ number }) => number)
                    .filter((number) => number !== playing),
                )
              }
            >
              Keep only take {playing}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
