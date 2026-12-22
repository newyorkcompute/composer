"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useProjectStore } from "@/hooks/useProjectStore";
import { playbackEngine } from "@/lib/audio/playback-engine";
import { activeTakeFit, clipTakes, type AudioClip } from "@/lib/project";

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
  const takes = clipTakes(clip);
  const playing = activeTakeFit(clip).number;
  const hasChoice = takes.length > 1;
  const { otherTakes } = clip;

  // Loaded ahead of time, so switching is instant while the song plays.
  useEffect(() => {
    playbackEngine.preloadTakes(otherTakes ?? []);
  }, [otherTakes]);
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
          <Button type="button" variant="secondary" size="sm" onClick={onTryAgain}>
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
