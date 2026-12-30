import { afterEach, describe, expect, it, vi } from "vitest";

import { executeChatTool } from "@/lib/agent/chat-tools";
import { plugins } from "@/lib/audio/plugins";
import {
  createEmptyAudioTrack,
  createEmptyMidiTrack,
  DEMO_PROJECT,
  type MidiTrack,
  type ProjectStore,
} from "@composer/song";
import { createInitialStore, projectReducer } from "@composer/song/store";

const { countFeature } = vi.hoisted(() => ({ countFeature: vi.fn() }));
vi.mock("@/lib/count-feature", () => ({ countFeature }));

const bass: MidiTrack = { ...createEmptyMidiTrack("Bass"), instrumentId: "sub-bass" };
const vocals = createEmptyAudioTrack("Vocals");

function setup(track: MidiTrack = bass) {
  let store: ProjectStore = createInitialStore({ ...DEMO_PROJECT, tracks: [track, vocals] });
  const run = (tool: string, input: Record<string, unknown>) =>
    executeChatTool(tool, input, {
      getStore: () => store,
      dispatch: (action) => {
        store = projectReducer(store, action);
      },
      getProjectGeneration: () => 0,
    });
  return {
    run,
    set: (input: Record<string, unknown>) =>
      run("setTrackInstrument", { trackId: track.id, ...input }),
    apply: () => {
      store = projectReducer(store, { type: "APPLY_PREVIEW" });
    },
    tracks: () => store.committed.tracks as MidiTrack[],
  };
}

const install = (...names: string[]) =>
  plugins.setAvailable(names.map((name) => ({ name, path: `/${name}.vst3`, kind: "instrument" as const })));

afterEach(() => {
  install();
  countFeature.mockReset();
});

describe("setTrackInstrument", () => {
  it("puts a plugin on a track, and one of our instruments back", async () => {
    install("Serum2");
    const app = setup();
    expect(await app.set({ plugin: "Serum2" })).toMatchObject({ ok: true });
    expect(countFeature).toHaveBeenCalledExactlyOnceWith("instrument plugin");
    expect(app.tracks()[0]).toMatchObject({ plugin: { name: "Serum2" }, instrumentId: "sub-bass" });
    expect(await app.run("getProjectOverview", {})).toMatchObject({
      plugins: ["Serum2"],
      tracks: expect.arrayContaining([
        expect.objectContaining({ name: "Bass", plugin: "Serum2", instrument: "sub-bass" }),
      ]),
    });

    await app.set({ instrument: "saw-lead" });
    expect(app.tracks()[0]).toMatchObject({ instrumentId: "saw-lead" });
    expect(app.tracks()[0]!.plugin).toBeUndefined();
  });

  it("keeps the sound of a plugin that the track already has", async () => {
    install("Serum2");
    const plugin = { name: "Serum2", state: "c291bmQ=" };
    const app = setup({ ...bass, plugin });
    expect(await app.set({ plugin: "Serum2" })).toMatchObject({ ok: true });
    expect(app.tracks()[0]!.plugin).toEqual(plugin);
    expect(countFeature).not.toHaveBeenCalled();
  });

  it("changes nothing for a plugin that isn't there, and says what is", async () => {
    const app = setup();
    expect(await app.set({ plugin: "Serum2" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/turned on in Settings/),
    });
    install("Diva", "Serum2");
    expect(await app.set({ plugin: "Serum" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Available: Diva, Serum2/),
    });
    expect(app.tracks()[0]).not.toHaveProperty("plugin");
  });

  it("refuses an audio track", async () => {
    const app = setup();
    expect(await app.set({ trackId: vocals.id, instrument: "piano" })).toMatchObject({ ok: false });
  });
});

describe("writeMidi with a plugin", () => {
  const part = { part: "Lead", instrument: "saw-lead", notes: "C4@0:1", barRange: { startBar: 0, endBar: 1 } };

  it("makes a track that the plugin plays", async () => {
    install("Serum2");
    const app = setup();
    await app.run("writeMidi", { ...part, plugin: "Serum2" });
    expect(countFeature).toHaveBeenCalledExactlyOnceWith("instrument plugin");
    app.apply();
    expect(app.tracks().find(({ name }) => name === "Lead")).toMatchObject({
      plugin: { name: "Serum2" },
      instrumentId: "saw-lead",
    });
  });

  it("adds nothing for a plugin that isn't there", async () => {
    const app = setup();
    expect(await app.run("writeMidi", { ...part, plugin: "Serum2" })).toMatchObject({ ok: false });
    app.apply();
    expect(app.tracks()).toHaveLength(2);
  });
});
