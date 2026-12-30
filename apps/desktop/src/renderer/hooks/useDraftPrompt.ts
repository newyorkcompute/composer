import { useState } from "react";

/** The words in the chat box, and what they are about. */
export function useDraftPrompt(projectGeneration: number) {
  const [prompt, setPrompt] = useState("");
  const [draftClip, setDraftClip] = useState<{ id: string; projectGeneration: number }>();
  if (draftClip && (!prompt || draftClip.projectGeneration !== projectGeneration)) {
    setDraftClip(undefined);
  }
  return {
    prompt,
    setPrompt,
    /** The one clip that a message put in the box is about, until the box is empty. */
    draftClipId: draftClip?.id,
    setDraftClipId: (id: string | undefined) =>
      setDraftClip(id === undefined ? undefined : { id, projectGeneration }),
  };
}
