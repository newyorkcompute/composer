import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { resolveProject } from "@composer/song";
import { describeProjectChanges } from "@composer/song/describe-changes";

/** One request can touch hundreds of clips, and the model reads this too. */
const MAX_CHANGES = 12;

/**
 * Runs a tool and adds to its result what it changed in the song. Looks only at the
 * tool's own dispatches, since the user can keep editing while a slow tool works.
 */
export async function recordToolChanges(
  deps: ChatToolDeps,
  runTool: (deps: ChatToolDeps) => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const changes: string[] = [];
  const output = await runTool({
    ...deps,
    dispatch: (action) => {
      const before = resolveProject(deps.getStore());
      deps.dispatch(action);
      changes.push(...describeProjectChanges(before, resolveProject(deps.getStore())));
    },
  });
  if (changes.length === 0) return output;
  const hidden = changes.length - MAX_CHANGES;
  return {
    ...output,
    changes:
      hidden > 0 ? [...changes.slice(0, MAX_CHANGES), `and ${hidden} more`] : changes,
  };
}
