import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createEmptyAudioTrack,
  DEFAULT_AUDIO_CLIP_FIELDS,
  DEMO_PROJECT,
  type Project,
} from "../renderer/lib/project";
import { createProjectFile } from "../shared/project-file";
import { writeCheckpoint } from "./chat-checkpoints";
import { createManualBackupFilename } from "./project-manual-backup";
import { deleteRemovedTakes } from "./removed-take-cleanup";

function projectPlaying(assetPath: string, otherTakes: string[] = []): Project {
  const track = createEmptyAudioTrack("Audio");
  const clip = {
    id: "clip",
    trackId: track.id,
    name: "Clip",
    startBeat: 0,
    durationBeats: 4,
    assetPath,
    locked: false,
    ...DEFAULT_AUDIO_CLIP_FIELDS,
    otherTakes: otherTakes.map((other, index) => ({
      number: index + 2,
      gain: 1,
      shiftBeats: 0,
      assetPath: other,
    })),
  };
  return { ...DEMO_PROJECT, tracks: [{ ...track, clips: [clip] }] };
}

describe("deleteRemovedTakes", () => {
  let directory: string;
  const files = () => readdir(path.join(directory, "assets"));
  const backUp = async (contents: string) => {
    const backups = path.join(directory, ".composer-backups");
    await mkdir(backups, { recursive: true });
    await writeFile(path.join(backups, createManualBackupFilename()), contents);
  };

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), "composer-takes-"));
    await mkdir(path.join(directory, "assets"));
    for (const name of ["playing", "other", "removed", "unlisted"]) {
      await writeFile(path.join(directory, "assets", `${name}.wav`), name);
    }
  });
  afterEach(() => rm(directory, { recursive: true, force: true }));

  it("deletes only listed files that no clip or take uses", async () => {
    const project = {
      ...projectPlaying("assets/playing.wav", ["assets/other.wav"]),
      removedTakeAssets: [
        "assets/playing.wav",
        "assets/other.wav",
        "assets/removed.wav",
        "assets/already-gone.wav",
      ],
    };
    const cleaned = await deleteRemovedTakes(directory, project);
    expect((await files()).sort()).toEqual([
      "other.wav",
      "playing.wav",
      "unlisted.wav",
    ]);
    expect(cleaned).not.toHaveProperty("removedTakeAssets");
  });

  it("keeps a file while the chat can go back to a song that plays it", async () => {
    await writeCheckpoint(directory, "m1", projectPlaying("assets/removed.wav"));
    const cleaned = await deleteRemovedTakes(directory, {
      ...projectPlaying("assets/playing.wav"),
      removedTakeAssets: ["assets/removed.wav", "assets/other.wav"],
    });
    expect((await files()).sort()).toEqual(["playing.wav", "removed.wav", "unlisted.wav"]);
    expect(cleaned.removedTakeAssets).toEqual(["assets/removed.wav"]);
  });

  it("keeps a file while a backup still plays it", async () => {
    await backUp(
      JSON.stringify(createProjectFile(projectPlaying("assets/removed.wav"))),
    );
    const project = {
      ...projectPlaying("assets/playing.wav"),
      removedTakeAssets: ["assets/removed.wav", "assets/other.wav"],
    };
    const cleaned = await deleteRemovedTakes(directory, project);
    expect(await files()).toContain("removed.wav");
    expect(await files()).not.toContain("other.wav");
    expect(cleaned.removedTakeAssets).toEqual(["assets/removed.wav"]);
  });

  it("deletes nothing when a backup cannot be read", async () => {
    await backUp("not a project");
    const project = {
      ...projectPlaying("assets/playing.wav"),
      removedTakeAssets: ["assets/removed.wav"],
    };
    expect(await deleteRemovedTakes(directory, project)).toBe(project);
    expect(await files()).toContain("removed.wav");
  });
});
