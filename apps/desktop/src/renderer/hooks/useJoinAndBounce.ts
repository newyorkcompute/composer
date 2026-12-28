"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  renderBouncedClip,
  renderJoinedClip,
  RenderToClipError,
  type RenderedClip,
} from "@/lib/editor/render-to-clip";
import { pluginStandIns } from "@/lib/audio/plugins";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";
import {
  findTrack,
  joinMidiClips,
  keepsCrossfades,
  rejoinAudioClips,
  type AudioClip,
  type MidiClip,
  type Project,
  type ProjectPatch,
  type Track,
  type TrackId,
} from "@composer/song";
import type { ClipGroupItem } from "@composer/song/clip-edit";
import { MAX_NOTES_PER_CLIP, MAX_PROJECT_TRACKS } from "@composer/song/project-file";
import { isSameData } from "@composer/song/same-data";
import { dispatchAndRender } from "./dispatch-and-render";
import { useProjectStore } from "./useProjectStore";

interface JoinedTrack {
  track: Track;
  clips: readonly (MidiClip | AudioClip)[];
}

/** The clips of each track that has more than one of them. */
export function clipsToJoin(
  project: Pick<Project, "tracks">,
  items: readonly ClipGroupItem[],
): JoinedTrack[] {
  return project.tracks.flatMap((track) => {
    const clips = items.filter(({ trackId }) => trackId === track.id).map(({ clip }) => clip);
    return clips.length > 1 ? [{ track, clips }] : [];
  });
}

/** What a rendered track sounds like. Its fader and name can change while it renders. */
const soundOf = (project: Project, trackId: TrackId) => {
  const track = findTrack(project, trackId);
  if (!track) return null;
  const { clips, inserts, automation } = track;
  const { tempo, timeSignature } = project;
  const instrument = track.kind === "midi" ? [track.instrumentId, track.plugin, track.samples] : [];
  return { tempo, timeSignature, clips, inserts, automation, instrument };
};

/** Null for audio that only a new file can hold. */
function joinWithoutRendering({ track, clips }: JoinedTrack): MidiClip | AudioClip | null {
  if (track.kind === "audio") return rejoinAudioClips(clips as AudioClip[]);
  const joined = joinMidiClips(clips as MidiClip[], MAX_NOTES_PER_CLIP);
  if (!joined) throw new RenderToClipError("They have too many notes for one clip");
  return joined;
}

/** An overlap with a clip that stays can only fade at the ends of the joined clip. */
function checkCrossfades({ track, clips }: JoinedTrack, joined: MidiClip | RenderedClip): void {
  if (track.kind === "midi") return;
  const clip = { ...(joined as RenderedClip), trackId: track.id };
  if (!keepsCrossfades(track.clips, clips as AudioClip[], clip)) {
    throw new RenderToClipError("One of them crossfades with a clip that isn’t selected. Select that one too");
  }
}

function replaceClips(
  { track, clips }: JoinedTrack,
  joined: MidiClip | RenderedClip,
): ProjectPatch[] {
  const trackId = track.id;
  if (track.kind === "midi") {
    return [
      ...clips.map(({ id }) => ({ type: "removeMidiClip" as const, trackId, clipId: id })),
      { type: "addMidiClip", trackId, clip: joined as MidiClip },
    ];
  }
  return [
    ...clips.map(({ id }) => ({ type: "removeAudioClip" as const, trackId, clipId: id })),
    { type: "addAudioClip", trackId, clip: { ...(joined as RenderedClip), trackId } },
  ];
}

/**
 * Edits that turn several sounds into one clip. Each is one undo step. They render on the side,
 * so the song can play on meanwhile.
 */
export function useJoinAndBounce() {
  const { project, store, dispatch, projectGeneration } = useProjectStore();
  const latest = useRef({ project, store, projectGeneration });
  useLayoutEffect(() => {
    latest.current = { project, store, projectGeneration };
  });
  const [progress, setProgress] = useState<string | null>(null);
  /** Shown until the next change to the project or selection. */
  const [notice, setNotice] = useState<{ text: string; project: Project } | null>(null);
  const isRendering = useRef(false);

  const report = useCallback((text: string) => {
    setNotice({ text, project: latest.current.project });
  }, []);

  /** Runs `render`, then `apply` unless the tracks it was for have changed. */
  const renderThen = useCallback(
    async <Result,>(
      { label, failure, trackIds }: { label: string; failure: string; trackIds: TrackId[] },
      /** Hands each rendered clip to `stage`, so that its file goes if it isn't used after all. */
      render: (stage: (clip: RenderedClip) => RenderedClip) => Promise<Result>,
      apply: (result: Result) => void,
    ) => {
      if (isRendering.current) return;
      isRendering.current = true;
      const before = latest.current;
      const staged: RenderedClip[] = [];
      const discard = () =>
        Promise.all(
          staged.map(({ assetPath }) => cleanupStagedAsset(assetPath, before.projectGeneration)),
        );
      setProgress(label);
      try {
        const result = await render((clip) => {
          staged.push(clip);
          return clip;
        });
        const now = latest.current;
        if (now.projectGeneration !== before.projectGeneration) {
          await discard();
          return;
        }
        // Undo swaps in copies, so an unchanged track can still be another object.
        const isUnchanged = trackIds.every((id) =>
          isSameData(soundOf(before.project, id), soundOf(now.project, id)),
        );
        if (!isUnchanged) {
          await discard();
          report("The track changed meanwhile, so nothing was added. Try again.");
          return;
        }
        apply(result);
      } catch (error) {
        await discard();
        if (latest.current.projectGeneration !== before.projectGeneration) return;
        const reason = error instanceof RenderToClipError ? `. ${error.message}.` : "";
        if (!reason) console.error(failure, error);
        report(`${failure}${reason}`);
      } finally {
        isRendering.current = false;
        setProgress(null);
      }
    },
    [report],
  );

  /** Makes one clip of the clips on each track. */
  const joinClips = useCallback(
    async (items: readonly ClipGroupItem[]) => {
      const { project, projectGeneration } = latest.current;
      const targets = clipsToJoin(project, items);
      if (targets.length === 0) return;
      await renderThen(
        {
          label: "Joining the clips…",
          failure: "Could not join these clips",
          trackIds: targets.map(({ track }) => track.id),
        },
        async (stage) => {
          const joins = [];
          for (const target of targets) {
            const { track } = target;
            const joined =
              joinWithoutRendering(target) ??
              // react-doctor-disable-next-line react-doctor/async-await-in-loop -- a failure has to know which files to delete
              stage(await renderJoinedClip(project, track, target.clips as AudioClip[], projectGeneration));
            checkCrossfades(target, joined);
            joins.push({ target, joined });
          }
          return joins;
        },
        (joins) => {
          dispatchAndRender(dispatch, {
            type: "COMMIT_PATCHES",
            patches: joins.flatMap(({ target, joined }) => replaceClips(target, joined)),
          });
          dispatch({
            type: "SET_SELECTION",
            selection: {
              ...latest.current.project.selection,
              clipIds: joins.map(({ joined }) => joined.id),
              noteIds: [],
            },
          });
        },
      );
    },
    [dispatch, renderThen],
  );

  /** Adds a track's sound below it as audio, and mutes the track. */
  const bounceTrack = useCallback(
    async (trackId: TrackId) => {
      const { project, store, projectGeneration } = latest.current;
      const track = findTrack(project, trackId);
      if (!track || track.clips.length === 0) return;
      if (!findTrack(store.committed, trackId)) {
        report("Wait until the chat has finished this track");
        return;
      }
      await renderThen(
        {
          label: `Bouncing ${track.name}…`,
          failure: `Could not bounce ${track.name}`,
          trackIds: [trackId],
        },
        async (stage) => stage(await renderBouncedClip(project, track, projectGeneration)),
        (clip) => {
          if (latest.current.project.tracks.length >= MAX_PROJECT_TRACKS) {
            throw new RenderToClipError(`A song can have up to ${MAX_PROJECT_TRACKS} tracks`);
          }
          dispatchAndRender(dispatch, { type: "ADD_BOUNCED_TRACK", sourceTrackId: trackId, clip });
          const standIns = pluginStandIns({ ...project, tracks: [track] });
          if (standIns) report(standIns);
        },
      );
    },
    [dispatch, renderThen, report],
  );

  return {
    joinClips,
    bounceTrack,
    /** What is being rendered or went wrong, or null. */
    status: progress ?? (notice?.project === project ? notice.text : null),
  };
}
