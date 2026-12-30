"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { takeChoice } from "@composer/song";
import { useProjectContent } from "@/hooks/useProjectStore";
import { canTryAnother, tryAnotherRequest, type ChatRequest } from "@/lib/agent/chat-request";
import { findClipOnProject } from "@/lib/agent/scoped-overview";
import { switchTakeBy } from "@/lib/editor/take-switch";

/** Asks for another version of the clip a reply wrote, and switches between its takes. */
export function ChatReplyVersions({
  clipId,
  disabled,
  onTryAnother,
}: {
  clipId: string;
  disabled: boolean;
  onTryAnother?: (request: ChatRequest) => void;
}) {
  const { project, dispatch } = useProjectContent();
  const clip = findClipOnProject(project, clipId)?.clip;
  if (!clip) return null;
  const { numbers, playing } = takeChoice(clip);
  const isPaid = !("notes" in clip);

  return (
    <>
      {onTryAnother && canTryAnother(clip, project) && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={disabled}
          title={
            isPaid
              ? "Makes a new version and keeps this one. Each try costs about as much as the first."
              : "Writes a new version and keeps this one"
          }
          onClick={() => onTryAnother(tryAnotherRequest(clip))}
        >
          Try another
        </Button>
      )}
      {numbers.length > 1 && !clip.locked && (
        <div role="group" aria-label={`Takes of ${clip.name}`} className="flex items-center">
          <Button
            type="button"
            variant="quiet"
            size="icon-xs"
            aria-label="Previous take"
            onClick={() => dispatch(switchTakeBy(clip, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <output aria-label="Playing take" className="text-xs tabular-nums">
            Take {playing}
          </output>
          <Button
            type="button"
            variant="quiet"
            size="icon-xs"
            aria-label="Next take"
            onClick={() => dispatch(switchTakeBy(clip, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </>
  );
}
