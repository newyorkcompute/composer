import { expect, it, vi } from "vitest";

import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { AGENT_TOOL_DEFINITIONS } from "@composer/assistant/agent-tools";
import { createInitialStore, projectReducer, type AudioClip, type Project } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createEmptyAudioTrack } from "@composer/song/helpers";
import { createProjectFile, parseProjectFile } from "@composer/song/project-file";
import { DEFAULT_AUDIO_CLIP_FIELDS } from "@composer/song/types";

const SECTIONS = [
  { id: "verse", name: "Verse", startBar: 0, endBar: 4 },
  { id: "chorus", name: "Chorus", startBar: 4, endBar: 6 },
  { id: "outro", name: "Outro", startBar: 6, endBar: 8 },
];

/** A track with one clip for every section, named after it. */
function songTrack(id: string, isLocked = false) {
  const clips = SECTIONS.map(({ name, startBar, endBar }): AudioClip => ({
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    id: `${id}-${name}`,
    trackId: id,
    name,
    startBeat: startBar * 4,
    durationBeats: (endBar - startBar) * 4,
    assetPath: "assets/a.wav",
    locked: isLocked,
  }));
  return { ...createEmptyAudioTrack(id), id, clips };
}

function setup(tracks: Project["tracks"] = [songTrack("drums"), songTrack("bass")]) {
  const project: Project = { ...EMPTY_PROJECT, lengthBars: 8, sections: SECTIONS, tracks };
  let store = createInitialStore(project);
  const moveCycleWithBars = vi.fn();
  const deps: ChatToolDeps = {
    getStore: () => store,
    dispatch: (action) => {
      store = projectReducer(store, action);
    },
    getProjectGeneration: () => 0,
    moveCycleWithBars,
  };
  const song = store.committed;
  return {
    song,
    moveCycleWithBars,
    project: () => store.committed,
    undo: () => deps.dispatch({ type: "UNDO" }),
    arrange: async (...changes: unknown[]) =>
      (await executeChatTool(
        "arrangeSong",
        AGENT_TOOL_DEFINITIONS.arrangeSong.inputSchema.parse({ changes }),
        deps,
      )) as { ok: boolean; error?: string },
  };
}

const labels = ({ sections }: Project) =>
  sections.map(({ name, startBar, endBar }) => `${name} ${startBar}-${endBar}`);
/** What each track plays, in order. */
const music = ({ tracks }: Project) =>
  tracks.map(({ clips }) =>
    [...clips]
      .sort((a, b) => a.startBeat - b.startBeat)
      .map(({ name, startBeat }) => `${name}@${startBeat / 4}`)
      .join(" "),
  );

it("repeats a section on every track, right after it or somewhere else", async () => {
  const { arrange, project, undo, song } = setup();
  expect(await arrange({ type: "repeat", sectionId: "chorus", copies: 2 })).toMatchObject({
    ok: true,
    lengthBars: 12,
  });
  expect(labels(project())).toEqual([
    "Verse 0-4", "Chorus 4-6", "Chorus 6-8", "Chorus 8-10", "Outro 10-12",
  ]);
  const played = "Verse@0 Chorus@4 Chorus@6 Chorus@8 Outro@10";
  expect(music(project())).toEqual([played, played]);
  expect(parseProjectFile(createProjectFile(project())).project.tracks).toEqual(project().tracks);
  undo();
  expect(project().tracks).toEqual(song.tracks);

  await arrange({ type: "repeat", sectionId: "chorus", copies: 1, toBar: 0 });
  expect(music(project())[0]).toBe("Chorus@0 Verse@2 Chorus@6 Outro@8");
});

it("makes several changes in order, in one undo step", async () => {
  const { arrange, project, undo, song, moveCycleWithBars } = setup();
  await arrange(
    { type: "delete", startBar: 0, endBar: 2 },
    { type: "move", sectionId: "outro", toBar: 0 },
    { type: "insertEmptyBars", atBar: 2, bars: 1 },
  );
  expect(labels(project())).toEqual(["Outro 0-2", "Verse 3-5", "Chorus 5-7"]);
  expect(music(project())[1]).toBe("Outro@0 Verse@3 Chorus@5");
  expect(moveCycleWithBars).toHaveBeenCalledExactlyOnceWith(
    [expect.any(Array), expect.any(Array), expect.any(Array)],
    4,
  );
  undo();
  expect(project().tracks).toEqual(song.tracks);
  expect(labels(project())).toEqual(labels(song));
});

it.each([
  [{ type: "delete", sectionId: "gone" }, "Section not found: gone."],
  [{ type: "delete", startBar: 2 }, "Give a sectionId, or both startBar and endBar."],
  [{ type: "delete", startBar: 4, endBar: 9 }, "The song has only 8 bars."],
  [{ type: "delete", startBar: 4, endBar: 4 }, "endBar has to be after startBar."],
  [{ type: "move", sectionId: "chorus", toBar: 6 }, "Those bars are already there."],
  [{ type: "insertEmptyBars", atBar: 9, bars: 1 }, "Bar 10 is past the end of the song, which has 8 bars."],
])("changes nothing when one of the changes can't be made: %o", async (change, problem) => {
  const { arrange, project, moveCycleWithBars } = setup();
  const before = project();
  expect(await arrange({ type: "move", sectionId: "outro", toBar: 0 }, change)).toMatchObject(
    { ok: false },
  );
  expect(await arrange(change)).toMatchObject({ ok: false, error: `Nothing changed. ${problem}` });
  expect(project()).toBe(before);
  expect(moveCycleWithBars).not.toHaveBeenCalled();
});

it("names what is locked instead of moving it", async () => {
  const { arrange, project } = setup([songTrack("drums"), songTrack("bass", true)]);
  const before = project();
  expect(await arrange({ type: "delete", sectionId: "chorus" })).toMatchObject({
    ok: false,
    error: "Nothing changed. This would change what is locked: “Chorus”, “Outro”.",
  });
  expect(project()).toBe(before);
  // Nothing that is locked comes after the end of the song.
  expect(await arrange({ type: "insertEmptyBars", atBar: 8, bars: 4 })).toMatchObject({ ok: true });
});
