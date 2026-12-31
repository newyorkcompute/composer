// @vitest-environment jsdom
import "../../test/setup-react";
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { EMPTY_PROJECT, type Project } from "@composer/song";
import type { HeardPart } from "@/lib/audio/heard-project";
import { createMidiTrackFixture } from "@/components/editor/track-list/track-insert-test-fixtures";

const engine = vi.hoisted(() => ({ applyMix: vi.fn<(project: Project) => void>() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));
const session = vi.hoisted(() => ({
  clipHeardAsRecorded: null,
  heardPart: null as HeardPart | null,
}));
vi.mock("./useArrangementSession", () => ({ useArrangementSession: () => ({ ...session }) }));

import { useMixPreview } from "./useMixPreview";

const track = (id: string) => ({ ...createMidiTrackFixture({ inserts: [] }), id, name: id });
const song: Project = { ...EMPTY_PROJECT, tracks: [track("bass"), track("keys")] };
const heard = () =>
  engine.applyMix.mock.lastCall![0].tracks.map(({ volume, solo }) => ({ volume, solo }));
const show = () =>
  renderHook(({ project }) => useMixPreview(project, "keys"), { initialProps: { project: song } });

beforeEach(() => {
  vi.clearAllMocks();
  session.heardPart = null;
});

it("keeps a part playing alone during a drag and after it is cancelled", () => {
  session.heardPart = { startBeat: 0, endBeat: 4, aloneTrackIds: ["keys"] };
  const { result } = show();
  const { volume } = song.tracks[1]!;

  result.current.play({ volume: 0.25 });
  expect(heard()).toEqual([
    { volume: song.tracks[0]!.volume, solo: false },
    { volume: 0.25, solo: true },
  ]);
  result.current.undo();
  expect(heard()).toEqual([
    { volume: song.tracks[0]!.volume, solo: false },
    { volume, solo: true },
  ]);
});

it("goes back to the newest song when it changes during a drag", () => {
  const { result, rerender, unmount } = show();
  result.current.play({ volume: 0.25 });
  const [bass, keys] = song.tracks;
  rerender({ project: { ...song, tracks: [{ ...bass!, volume: 0.5 }, keys!] } });

  unmount();
  expect(heard().map(({ volume }) => volume)).toEqual([0.5, keys!.volume]);
});
