"use client";

import { findTakeFolderForClip } from "@composer/desktop/shared/take-folders";
import {
  clipsVisibleInArrangement,
  laneClipHeight,
  takeFolderLaneIndex,
  takeLaneTopOffset,
} from "@/lib/editor/take-folder-arrangement";
import { beatToPx } from "@/lib/editor/zoom";
import type { AudioClip, MidiClip, Project, StoreAction, Track } from "@/lib/project";
import type { ClipBlockProps } from "../ClipBlock";
import { ClipBlock } from "../ClipBlock";
import { TakeFolderCollapsedBadge } from "./TakeFolderCollapsedBadge";
import { TakeFolderLaneClip } from "./TakeFolderLaneClip";

type SharedClipBlockProps = Omit<
  ClipBlockProps,
  | "clip"
  | "trackId"
  | "trackKind"
  | "trackName"
  | "isSelected"
  | "isDragging"
  | "isPreview"
  | "isLocked"
  | "tempoBpm"
  | "onClipElement"
  | "audioSourceDurationBeats"
>;

export type ClipLaneTrackClipBlocksProps = SharedClipBlockProps & {
  track: Track;
  project: Project;
  trackRowHeight: number;
  pixelsPerBeat: number;
  visibleClips: readonly (MidiClip | AudioClip)[];
  selectedClipIdSet: ReadonlySet<string>;
  movePreviewByClipId: ReadonlyMap<string, unknown> | null | undefined;
  bindClipElement: (clipId: string) => (element: HTMLElement | null) => void;
  resolveDisplayClip: (clip: MidiClip | AudioClip) => MidiClip | AudioClip;
  resolveClipSourceDurationBeats: (
    track: Track,
    clip: MidiClip | AudioClip,
    isSelected: boolean,
    isPreview: boolean,
  ) => number | null;
  isPreviewClip: (trackId: string, clipId: string) => boolean;
  onClipPointerDown: ClipBlockProps["onClipPointerDown"];
  dispatch: (action: StoreAction) => void;
};

export function ClipLaneTrackClipBlocks({
  track,
  project,
  trackRowHeight,
  pixelsPerBeat,
  visibleClips,
  selectedClipIdSet,
  movePreviewByClipId,
  bindClipElement,
  resolveDisplayClip,
  resolveClipSourceDurationBeats,
  isPreviewClip,
  onClipPointerDown,
  dispatch,
  ...shared
}: ClipLaneTrackClipBlocksProps) {
  const arrangementClips = clipsVisibleInArrangement({
    clips: visibleClips,
    takeFolders: track.takeFolders,
  });

  return (
    <>
      {arrangementClips.map((clip) => {
        const folder = findTakeFolderForClip(track.takeFolders, clip.id);
        const isPreview = isPreviewClip(track.id, clip.id);
        const displayClip = resolveDisplayClip(clip);
        const isSelected = selectedClipIdSet.has(clip.id);
        const clipSourceDurationBeats = resolveClipSourceDurationBeats(
          track,
          clip,
          isSelected,
          isPreview,
        );

        const leftPx = beatToPx(displayClip.startBeat, pixelsPerBeat);
        const widthPx = Math.max(beatToPx(displayClip.durationBeats, pixelsPerBeat), 24);
        const useLaneLayout = Boolean(folder?.expanded);
        const laneTopPx = folder
          ? takeLaneTopOffset(trackRowHeight, takeFolderLaneIndex(folder, clip.id))
          : 0;
        const laneHeightPx = laneClipHeight(trackRowHeight);

        const showCollapsedBadge =
          folder &&
          !folder.expanded &&
          clip.id === folder.activeTakeClipId &&
          folder.takeClipIds.length > 1;

        const clipBlock = (
          <ClipBlock
            clip={displayClip}
            trackId={track.id}
            trackKind={track.kind}
            trackName={track.name}
            isSelected={isSelected}
            isDragging={movePreviewByClipId?.has(clip.id) ?? false}
            isPreview={isPreview}
            isLocked={clip.locked}
            trackRowHeight={trackRowHeight}
            pixelsPerBeat={pixelsPerBeat}
            tempoBpm={project.tempo}
            cacheNamespace={shared.cacheNamespace}
            projectMaxBeat={shared.projectMaxBeat}
            audioSnap={shared.audioSnap}
            audioSourceDurationBeats={clipSourceDurationBeats}
            onClipElement={bindClipElement(clip.id)}
            onClipPointerDown={onClipPointerDown}
            onClipDoubleClick={shared.onClipDoubleClick}
            onClipContextMenu={shared.onClipContextMenu}
            onClipKeyDown={shared.onClipKeyDown}
            trackAccentColor={shared.trackAccentColor}
            takeLaneLayout={
              useLaneLayout
                ? { topPx: 2, heightPx: Math.max(18, laneHeightPx - 4) }
                : undefined
            }
          />
        );

        if (useLaneLayout) {
          return (
            <TakeFolderLaneClip
              key={clip.id}
              laneTopPx={laneTopPx}
              laneHeightPx={laneHeightPx}
              clipLeftPx={leftPx}
              clipWidthPx={widthPx}
            >
              {clipBlock}
            </TakeFolderLaneClip>
          );
        }

        return (
          <span key={clip.id} className="editor-take-folder-clip-anchor">
            {clipBlock}
            {showCollapsedBadge && folder ? (
              <TakeFolderCollapsedBadge
                takeCount={folder.takeClipIds.length}
                clipLeftPx={leftPx}
                onExpand={() =>
                  dispatch({
                    type: "SET_TAKE_FOLDER_EXPANDED",
                    trackId: track.id,
                    folderId: folder.id,
                    expanded: true,
                  })
                }
              />
            ) : null}
          </span>
        );
      })}
    </>
  );
}