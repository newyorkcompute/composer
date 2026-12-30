import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { createSectionId } from "@composer/song";
import { planSongArrangement } from "@composer/song/arrange-song";
import { planSectionEdits } from "@composer/song/section-edits";
import { barBeats } from "@composer/song/time-signature";
import type { AgentToolInput } from "@composer/assistant/agent-tools";

const sectionList = (deps: ChatToolDeps) =>
  deps
    .getStore()
    .committed.sections.map(({ id, name, startBar, endBar }) => ({ id, name, startBar, endBar }));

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
  if ("error" in plan) {
    return { ok: false, error: `Nothing changed. ${plan.error}`, sections: sectionList(deps) };
  }
  deps.dispatch({ type: "COMMIT_PATCHES", patches: plan.patches });
  return { ok: true, sections: sectionList(deps), note: "Changed the sections (undoable)." };
}

/** Repeats, moves, deletes and inserts bars on every track in one undo step, or changes nothing. */
export function runArrangeSong(
  { changes }: AgentToolInput<"arrangeSong">,
  deps: ChatToolDeps,
): Record<string, unknown> {
  const { committed } = deps.getStore();
  const plan = planSongArrangement(committed, changes, crypto.randomUUID());
  if ("error" in plan) {
    return { ok: false, error: `Nothing changed. ${plan.error}`, sections: sectionList(deps) };
  }
  deps.moveCycleWithBars?.(
    plan.patches.map(({ pieces }) => pieces),
    barBeats(committed.timeSignature),
  );
  deps.dispatch({ type: "COMMIT_PATCHES", patches: plan.patches });
  return {
    ok: true,
    lengthBars: deps.getStore().committed.lengthBars,
    sections: sectionList(deps),
    note: "Arranged the song on every track (undoable).",
  };
}
