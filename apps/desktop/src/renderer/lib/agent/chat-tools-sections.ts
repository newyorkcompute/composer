import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { createSectionId } from "@composer/song";
import { planSectionEdits } from "@composer/song/section-edits";
import type { AgentToolInput } from "@composer/desktop/shared/agent-tools";

/** Adds, changes and removes sections in one undo step, or changes nothing. */
export function runEditSections(
  { add, update, remove }: AgentToolInput<"editSections">,
  deps: ChatToolDeps,
): Record<string, unknown> {
  const plan = planSectionEdits(deps.getStore().committed, {
    add: add?.map((section) => ({ ...section, id: createSectionId("sec") })),
    update,
    remove,
  });
  if ("patches" in plan) deps.dispatch({ type: "COMMIT_PATCHES", patches: plan.patches });
  const sections = deps
    .getStore()
    .committed.sections.map(({ id, name, startBar, endBar }) => ({ id, name, startBar, endBar }));
  return "error" in plan
    ? { ok: false, error: `Nothing changed. ${plan.error}`, sections }
    : { ok: true, sections, note: "Changed the sections (undoable)." };
}
