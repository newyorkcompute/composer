import { expect, it } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { AGENT_TOOL_DEFINITIONS } from "@composer/desktop/shared/agent-tools";
import { createInitialStore, projectReducer } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createProjectFile, parseProjectFile } from "@composer/song/project-file";

function setup() {
  let store = createInitialStore(EMPTY_PROJECT);
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
  };
  return {
    project: () => store.committed,
    undo: () => deps.dispatch({ type: "UNDO" }),
    edit: async (input: unknown) =>
      (await executeChatTool(
        "editSections",
        AGENT_TOOL_DEFINITIONS.editSections.inputSchema.parse(input),
        deps,
      )) as { ok: boolean; error?: string; sections: Array<{ id: string; name: string }> },
  };
}

const INTRO = { name: "Intro", startBar: 0, endBar: 8 };
const VERSE = { name: "Verse", startBar: 8, endBar: 24 };
const bars = ({ sections }: { sections: readonly { name: string; startBar: number; endBar: number }[] }) =>
  sections.map(({ name, startBar, endBar }) => `${name} ${startBar}-${endBar}`);

it("lays out a song in one undo step and makes room for it", async () => {
  const { edit, project, undo } = setup();
  const result = await edit({
    add: [VERSE, INTRO, { name: "Outro", startBar: 24, endBar: 40, color: "teal" }],
  });
  expect(result.ok).toBe(true);
  expect(bars(project())).toEqual(["Intro 0-8", "Verse 8-24", "Outro 24-40"]);
  expect(project().lengthBars).toBe(40);
  expect(parseProjectFile(createProjectFile(project())).project.sections).toEqual(project().sections);
  undo();
  expect(project()).toEqual(EMPTY_PROJECT);
});

it("lets sections trade places, split and go in one call", async () => {
  const { edit, project } = setup();
  const { sections } = await edit({ add: [INTRO, VERSE, { name: "Outro", startBar: 24, endBar: 32 }] });
  const [intro, verse, outro] = sections.map(({ id }) => id);
  await edit({
    update: [
      { sectionId: intro, startBar: 16, endBar: 24, name: "Drop" },
      { sectionId: verse, startBar: 0, endBar: 12 },
    ],
    add: [{ name: "Build", startBar: 12, endBar: 16 }],
    remove: [outro],
  });
  expect(bars(project())).toEqual(["Verse 0-12", "Build 12-16", "Drop 16-24"]);
  expect(project().sections.map(({ id }) => id)).toMatchObject([verse, expect.any(String), intro]);
});

it("says which sections are in the way and changes nothing", async () => {
  const { edit, project } = setup();
  const { sections } = await edit({ add: [INTRO, VERSE] });
  const before = project();
  const [{ id }] = sections;
  expect(await edit({ remove: [id], add: [{ name: "Drop", startBar: 20, endBar: 28 }] })).toEqual({
    ok: false,
    error: "Nothing changed. “Verse” (bars 9–24) and “Drop” (bars 21–28) overlap.",
    sections,
  });
  expect(await edit({ update: [{ sectionId: id, startBar: 8 }] })).toMatchObject({ ok: false });
  expect(await edit({ update: [{ sectionId: id, endBar: 4 }], remove: [id] })).toMatchObject({ ok: false });
  expect(await edit({ remove: ["gone"] })).toMatchObject({ ok: false });
  expect(project()).toBe(before);
});
