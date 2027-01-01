"use client";

import { Button } from "@composer/ui/components/button";
import { useComposerBusy } from "@/hooks/useComposerBusy";
import { useProjectStore } from "@/hooks/useProjectStore";
import { tryAnotherRequest, type ChatRequest } from "@/lib/agent/chat-request";
import { takeChoice, type AudioClip } from "@composer/song";

interface AudioEditorTakesProps {
  clip: AudioClip;
  canEdit: boolean;
  onChatRequest?: (request: ChatRequest) => void;
  isTimingShown: boolean;
  /** Undefined while the clip's timing can't be edited. */
  onShowTiming?: (isShown: boolean) => void;
}

export function AudioEditorTakes({
  clip,
  canEdit,
  onChatRequest,
  isTimingShown,
  onShowTiming,
}: AudioEditorTakesProps) {
  const { dispatch } = useProjectStore();
  const controlsDisabled = useComposerBusy();
  const { numbers, heard } = takeChoice(clip);
  const hasChoice = numbers.length > 1;
  const used = new Set(heard);
  const unused = numbers.filter((number) => !used.has(number));

  if (!canEdit || (!hasChoice && !clip.generationMetadata)) return null;

  const remove = (takeNumbers: number[]) =>
    dispatch({ type: "REMOVE_CLIP_TAKES", clipId: clip.id, takeNumbers });

  return (
    <section className="editor-audio-editor-takes" aria-label="Takes">
      {hasChoice && (
        <>
          <h2>Takes</h2>
          {!isTimingShown && <p>Click a line to use it. Drag to pick any stretch.</p>}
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
        {hasChoice && onShowTiming && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onShowTiming(!isTimingShown)}
          >
            {isTimingShown ? "Show takes" : "Edit timing"}
          </Button>
        )}
        {hasChoice && heard.length === 1 && (
          <Button type="button" variant="secondary" size="sm" onClick={() => remove(heard)}>
            Remove take {heard[0]}
          </Button>
        )}
        {unused.length > 0 && (
          <Button type="button" variant="secondary" size="sm" onClick={() => remove(unused)}>
            {heard.length === 1 ? `Keep only take ${heard[0]}` : "Remove unused takes"}
          </Button>
        )}
      </div>
    </section>
  );
}
