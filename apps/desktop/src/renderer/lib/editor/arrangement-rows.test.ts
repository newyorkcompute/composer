import { describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  createInitialStore,
  createSharedEffect,
  EMPTY_PROJECT,
  projectReducer,
  type Project,
} from "@composer/song";
import { arrangementRows, resolveTrackDrop } from "./arrangement-rows";

/** Kick and Snare in Drums, between Keys and Bass. */
function song({ collapsed = false, members = ["kick", "snare"] } = {}): Project {
  const tracks = ["keys", "kick", "snare", "bass"].map((id) => ({
    ...createEmptyAudioTrack(id),
    id,
  }));
  const grouped = projectReducer(createInitialStore({ ...EMPTY_PROJECT, tracks }), {
    type: "SAVE_TRACK_GROUP",
    group: { id: "drums", name: "Drums" },
    trackIds: members,
  });
  return projectReducer(grouped, { type: "SET_GROUP_COLLAPSED", groupId: "drums", collapsed })
    .committed;
}

const rowIds = (project: Project) =>
  arrangementRows(project).map((row) => {
    if (row.kind === "track") return row.track.id;
    return row.kind === "group" ? row.group.id : row.effect.id;
  });

/** The rows after dropping a track, with the tracks of the group marked. */
function drop(project: Project, trackId: string, rowIndex: number) {
  const next = projectReducer(createInitialStore(project), {
    type: "REORDER_TRACKS",
    trackId,
    ...resolveTrackDrop(project, trackId, rowIndex),
  }).committed;
  return next.tracks.map(({ id, groupId }) => (groupId ? `${groupId}/${id}` : id));
}

describe("arrangementRows", () => {
  it("gives a group its own row above its tracks", () => {
    expect(rowIds(song())).toEqual(["keys", "drums", "kick", "snare", "bass"]);
  });

  it("puts shared effects last, where a dropped track ends up above them", () => {
    const project = { ...song(), sharedEffects: [{ ...createSharedEffect("delay", []), id: "fx" }] };
    expect(rowIds(project)).toEqual(["keys", "drums", "kick", "snare", "bass", "fx"]);
    expect(drop(project, "keys", 5)).toEqual(["drums/kick", "drums/snare", "bass", "keys"]);
  });

  it("leaves out the tracks of a folded group", () => {
    expect(rowIds(song({ collapsed: true }))).toEqual(["keys", "drums", "bass"]);
  });
});

describe("resolveTrackDrop", () => {
  it("joins a group between its tracks", () => {
    expect(drop(song(), "bass", 3)).toEqual(["keys", "drums/kick", "drums/bass", "drums/snare"]);
  });

  it("stays out of the group just below its last track", () => {
    expect(drop(song(), "keys", 3)).toEqual(["drums/kick", "drums/snare", "keys", "bass"]);
  });

  it("leaves the group above it or further down", () => {
    expect(drop(song(), "snare", 1)).toEqual(["keys", "snare", "drums/kick", "bass"]);
    expect(drop(song(), "kick", 4)).toEqual(["keys", "drums/snare", "bass", "kick"]);
  });

  it("changes places inside the group", () => {
    expect(drop(song(), "kick", 3)).toEqual(["keys", "drums/snare", "drums/kick", "bass"]);
  });

  it("passes a folded group as one row", () => {
    const folded = song({ collapsed: true });
    expect(drop(folded, "bass", 1)).toEqual(["keys", "bass", "drums/kick", "drums/snare"]);
    expect(drop(folded, "keys", 1)).toEqual(["drums/kick", "drums/snare", "keys", "bass"]);
  });

  it("takes the only track out of its group in place", () => {
    expect(drop(song({ members: ["kick"] }), "kick", 1)).toEqual(["keys", "kick", "snare", "bass"]);
  });
});
