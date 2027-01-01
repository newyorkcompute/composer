import { useState } from "react";

interface DraftClip {
  id: string;
  projectGeneration: number;
  /** Whether it was made for this message, which wasn't sent yet. */
  isNew: boolean;
}

/** The words in the chat box, and what they are about. */
export function useDraftPrompt(
  projectGeneration: number,
  /** Whether a clip shows in the box. Such a clip stays without words. */
  isAttachment: (clipId: string) => boolean,
) {
  const [prompt, setPrompt] = useState("");
  const [draftClip, setDraftClip] = useState<DraftClip>();
  if (
    draftClip &&
    (draftClip.projectGeneration !== projectGeneration || (!prompt && !isAttachment(draftClip.id)))
  ) {
    setDraftClip(undefined);
  }
  return {
    prompt,
    setPrompt,
    /** The one clip that a message put in the box is about. */
    draftClipId: draftClip?.id,
    isDraftClipNew: draftClip?.isNew ?? false,
    setDraftClipId: (id: string | undefined, isNew = false) =>
      setDraftClip(id === undefined ? undefined : { id, projectGeneration, isNew }),
  };
}
