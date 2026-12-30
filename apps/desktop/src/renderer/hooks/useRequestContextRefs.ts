import { useState } from "react";

import type { AgentContextRef } from "@composer/assistant/chat-request";
import type { Project } from "@composer/song";
import { clipContextRefs } from "@/lib/agent/chat-context-refs";

/** What a retry of the last request is about: its own clip if it had one, or else what is selected. */
export function useRequestContextRefs(
  project: Project,
  projectGeneration: number,
  selected: AgentContextRef[],
) {
  const [last, setLast] = useState<{ clipId?: string; projectGeneration: number } | null>(null);
  const clipId = last?.projectGeneration === projectGeneration ? last.clipId : undefined;
  return {
    requestContextRefs: clipId ? clipContextRefs(project, clipId) : selected,
    /** Called with each request that is sent, also without a clip. */
    setRequestClip: (clipId: string | undefined) => setLast({ clipId, projectGeneration }),
  };
}
