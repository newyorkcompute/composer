import { useState } from "react";

/** The words in the chat box. */
export function useDraftPrompt() {
  const [prompt, setPrompt] = useState("");
  /** The one clip that a message put back in the box is about, until the box is empty. */
  const [draftClipId, setDraftClipId] = useState<string>();
  if (!prompt && draftClipId) setDraftClipId(undefined);
  return { prompt, setPrompt, draftClipId, setDraftClipId };
}
