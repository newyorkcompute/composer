import { describe, expect, it, vi } from "vitest";
import { EMPTY_PROJECT, createInitialStore, projectReducer } from "@/lib/project";
import { executeChatTool } from "./chat-tools";

/** Like the app, the store only shows a change once React has rendered it. */
function setup() {
  let store = createInitialStore(EMPTY_PROJECT);
  let rendered = store;
  return {
    run: async (tool: string, input: Record<string, unknown>) => {
      rendered = store;
      return executeChatTool(tool, input, {
        getStore: () => rendered,
        dispatch: vi.fn((action: Parameters<typeof projectReducer>[1]) => {
          store = projectReducer(store, action);
        }),
        getProjectGeneration: () => 0,
      });
    },
    project: () => store.committed,
  };
}

describe("project setting tools", () => {
  it.each([
    ["setKey", { key: "A" }, { ok: true, key: "A" }],
    ["setScale", { scale: "naturalMinor" }, { ok: true, scale: "naturalMinor" }],
    ["setTempo", { tempo: 97 }, { ok: true, tempo: 97 }],
  ])("%s reports the new value", async (tool, input, expected) => {
    const editor = setup();
    expect(await editor.run(tool, input)).toEqual(expected);
    expect(editor.project()).toMatchObject(input);
  });

  it("lists the sections as they are after each change", async () => {
    const editor = setup();
    const added = await editor.run("addSection", { name: "Intro", startBar: 0, endBar: 4 });
    expect(added).toMatchObject({ ok: true, sections: [{ name: "Intro" }] });
    const sectionId = editor.project().sections[0]!.id;

    expect(
      await editor.run("updateSection", { sectionId, name: "Drop" }),
    ).toMatchObject({ ok: true, sections: [{ name: "Drop" }] });
    expect(await editor.run("removeSection", { sectionId })).toMatchObject({
      ok: true,
      sections: [],
    });
  });

  it("does not claim a section change that did not happen", async () => {
    const editor = setup();
    expect(await editor.run("removeSection", { sectionId: "missing" })).toMatchObject({
      ok: false,
    });
  });
});
