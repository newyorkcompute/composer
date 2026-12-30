"use client";

import { Button } from "@composer/ui/components/button";
import { useComposerBusy } from "@/hooks/useComposerBusy";
import { useProjectStore } from "@/hooks/useProjectStore";
import { tryAnotherRequest, type ChatRequest } from "@/lib/agent/chat-request";
import { activeTakeFit, clipTakes, type AudioClip } from "@composer/song";

interface AudioEditorTakesProps {
  clip: AudioClip;
  canEdit: boolean;
  onChatRequest?: (request: ChatRequest) => void;
}

export function AudioEditorTakes({
  clip,
  canEdit,
  onChatRequest,
}: AudioEditorTakesProps) {
  const { dispatch } = useProjectStore();
  const controlsDisabled = useComposerBusy();
  const takes = clipTakes(clip);
  const playing = activeTakeFit(clip).number;
  const hasChoice = takes.length > 1;
  const hasGeneratedTake = takes.some((take) => take.generationMetadata);

  if (!canEdit || (!hasChoice && !clip.generationMetadata)) return null;

  const remove = (takeNumbers: number[]) =>
    dispatch({ type: "REMOVE_CLIP_TAKES", clipId: clip.id, takeNumbers });

  return (
    <section className="editor-audio-editor-takes" aria-label="Takes">
      {hasChoice && (
        <>
          <h2>Takes</h2>
          <div role="group" aria-label="Play take">
            {takes.map(({ number, generationMetadata }) => (
              <Button
                key={number}
                type="button"
                size="xs"
                variant={number === playing ? "default" : "secondary"}
                aria-label={`Take ${number}`}
                aria-pressed={number === playing}
                title={generationMetadata?.prompt ?? (hasGeneratedTake ? "Original audio" : undefined)}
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
        {clip.generationMetadata && onChatRequest && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            // One request at a time. A queued one could land on another clip.
            disabled={controlsDisabled}
            onClick={() => onChatRequest(tryAnotherRequest(clip))}
          >
            Try another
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
