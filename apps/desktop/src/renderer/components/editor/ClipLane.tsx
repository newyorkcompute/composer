"use client";

import { barBeats } from "@composer/song/time-signature";
import { useMemo, useRef } from "react";
import { useArrangementScrollViewport } from "@/hooks/useArrangementScrollViewport";
import { useClipLaneInteraction } from "@/hooks/useClipLaneInteraction";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useSetSelectionBarRange } from "@/hooks/useArrangementSession";
import { useProjectContent } from "@/hooks/useProjectStore";
import { useTrackReorderPreview } from "@/hooks/useTrackReorderPreview";
import { arrangementRows } from "@/lib/editor/arrangement-rows";
import { projectEndBeat } from "@composer/song/clip-edit";
import { beatsToNextClip } from "@/lib/editor/clip-geometric-preview";
import { clipsForTrackWithMovePreview } from "@/lib/editor/clip-track-move";
import type { AudioClipEdits } from "@/hooks/useAudioClipEdits";
import type { ArrangementClipCommands } from "@/hooks/useArrangementClipCommands";
import { isGroupAudible, isTrackAudible } from "@/lib/audio/track-audible";
import { cachedSourceDurationBeats } from "@/lib/editor/cached-source-duration";
import {
  barToPx,
  barGridBackground,
  HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR,
} from "@/lib/editor/zoom";
import { resolveTrackAccentColor } from "@/lib/editor/track-accent-color";
import { projectWithTrackReorderPreview } from "@/lib/editor/track-reorder";
import {
  groupChannel,
  groupTracks,
  isPreviewOnlyClip,
  masterChannel,
  type AudioClip,
  type AutomationChannel,
  type BarRange,
} from "@composer/song";
import { MASTER_CHANNEL_ID } from "@composer/song/mix-channels";
import { isAutomationShown } from "@/lib/editor/automation-lane-ui-store";
import { filterClipsInViewport } from "@/lib/editor/viewport-window";
import type { AudioGenerationTarget } from "@/lib/music/audio-generation-preview";
import type { ArrangementDropGuide } from "@/lib/editor/drop-import-options";
import { AudioGenerationDraftRange } from "./AudioGenerationDraftRange";
import { ClipActionBar } from "./ClipActionBar";
import { ClipBlock } from "./ClipBlock";
import { ClipCrossfades } from "./ClipCrossfades";
import { ClipLaneContextMenu } from "./ClipLaneContextMenu";
import { ClipContextMenu } from "./ClipContextMenu";
import { GroupLane } from "./GroupLane";
import { ClipLanePlayhead } from "./ClipLanePlayhead";
import { SharedEffectLane } from "./SharedEffectLane";
import { TrackAutomationLane } from "./automation/TrackAutomationLane";
import { ClipLaneTrackRow } from "./ClipLaneTrackRow";
import { MasterLane } from "./MasterLane";
import { useAutomationLaneUi } from "@/hooks/useAutomationLaneUi";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import type { ChatRequest } from "@/lib/agent/chat-request";

export function ClipLane({
  commands,
  audioClipEdits,
  onClipOpen,
  onChatRequest,
  onGenerateAudioHere,
  audioGenerationDraft,
  onAudioGenerationDraftRangeChange,
  dropGuide = null,
}: {
  commands: ArrangementClipCommands;
  audioClipEdits: AudioClipEdits;
  onClipOpen?: () => void;
  onChatRequest: (request: ChatRequest) => void;
  onGenerateAudioHere?: (target: AudioGenerationTarget) => void;
  audioGenerationDraft?: AudioGenerationTarget | null;
  onAudioGenerationDraftRangeChange?: (barRange: BarRange) => void;
  dropGuide?: ArrangementDropGuide | null;
}) {
  const clipAreaRef = useRef<HTMLDivElement>(null);
  const automationUi = useAutomationLaneUi();
  const { snapMode } = useArrangementSession();
  const setSelectionBarRange = useSetSelectionBarRange();
  const { project: viewportProject } = useProjectContent();
  const { pixelsPerBeat: viewportPixelsPerBeat, trackRowHeight: viewportTrackRowHeight } =
    useArrangementZoom();
  const viewportBeatsPerBar = barBeats(viewportProject.timeSignature);

  const viewport = useArrangementScrollViewport(clipAreaRef, ".editor-clip-scroll-wrap", {
    trackRowHeight: viewportTrackRowHeight,
    pixelsPerBeat: viewportPixelsPerBeat,
    rowCount: arrangementRows(viewportProject).length,
    maxBeat: projectEndBeat(viewportProject.lengthBars, viewportBeatsPerBar),
  });

  const {
    project,
    store,
    dispatch,
    pixelsPerBeat,
    trackRowHeight,
    beatsPerBar,
    laneMenuController,
    clipMenuController,
    setClipColor,
    marqueeRect,
    handleRowPointerDown,
    handleSpacerPointerDown,
    handleBackgroundPointerDown,
    handleSpacerContextMenu,
    openLaneContextMenu,
    movePreviewByClipId,
    bindClipElement,
    displaySelectedClipIds,
    selectedClipIdSet,
    alwaysKeepClipIds,
    resolveDisplayClip,
    handleClipPointerDown,
    handleClipDoubleClickEvent,
    handleClipContextMenu,
    handleClipKeyDown,
    suppressLaneClickAfterDraftDrag,
    selectAllClipsOnTrack,
    projectMaxBeat,
    audioSnap,
    waveformCacheNamespace,
  } = useClipLaneInteraction({
    clipAreaRef,
    onClipOpen,
    viewportBeatRange: viewport.beatRange,
    viewportRowRange: viewport.rowRange,
  });

  const totalWidth = barToPx(project.lengthBars, beatsPerBar, pixelsPerBeat);
  const gridBackground = barGridBackground(project.timeSignature, pixelsPerBeat);
  const reorderPreview = useTrackReorderPreview();
  const displayProject = useMemo(
    () => projectWithTrackReorderPreview(project, reorderPreview),
    [project, reorderPreview],
  );
  const displayTracks = displayProject.tracks;
  const displayRows = useMemo(() => arrangementRows(displayProject), [displayProject]);
  const selectedTrackIdSet = useMemo(
    () => new Set(project.selection.trackIds),
    [project.selection.trackIds],
  );

  const automationLane = (channel: AutomationChannel) =>
    isAutomationShown(automationUi, channel.id) ? (
      <TrackAutomationLane
        channel={channel}
        target={automationUi.target}
        projectEndBeat={projectMaxBeat}
        pixelsPerBeat={pixelsPerBeat}
        trackRowHeight={trackRowHeight}
        snapMode={snapMode}
        beatsPerBar={beatsPerBar}
        dispatch={dispatch}
        selectedPointIds={automationUi.selectedPointIds}
      />
    ) : null;

  return (
    <div className="editor-clip-background" onPointerDown={handleBackgroundPointerDown}>
      <div
        ref={clipAreaRef}
        className="editor-clip-area"
        style={{
          "--clip-area-width": `calc(${totalWidth}px * var(${HORIZONTAL_ZOOM_PREVIEW_SCALE_VAR}, 1))`,
          "--clip-area-background": gridBackground,
        }}
        data-marquee-active={marqueeRect ? "true" : "false"}
      >
        {viewport.topSpacerHeight > 0 && (
          <div
            key="track-spacer-top"
            className="editor-virtual-spacer"
            style={{ "--spacer-height": `${viewport.topSpacerHeight}px` }}
            data-track-spacer="top"
            data-track-index={Math.max(0, viewport.rowRange.startIndex - 1)}
            aria-hidden
            onPointerDown={handleSpacerPointerDown}
            onContextMenu={handleSpacerContextMenu}
          />
        )}
        {displayRows
          .slice(viewport.rowRange.startIndex, viewport.rowRange.endIndex)
          .map((row) => {
            if (row.kind === "group") {
              return (
                <GroupLane
                  key={row.group.id}
                  group={row.group}
                  tracks={groupTracks(displayProject, row.group.id)}
                  isAudible={isGroupAudible(row.group, displayProject)}
                  isSelected={project.selection.channelId === row.group.id}
                  onPointerDown={(event) => handleRowPointerDown(event, null)}
                  trackRowHeight={trackRowHeight}
                  pixelsPerBeat={pixelsPerBeat}
                  automationLane={automationLane(groupChannel(row.group))}
                />
              );
            }
            if (row.kind === "effect") {
              return (
                <SharedEffectLane
                  key={row.effect.id}
                  effect={row.effect}
                  project={displayProject}
                  isSelected={project.selection.channelId === row.effect.id}
                  onPointerDown={(event) => handleRowPointerDown(event, null)}
                  trackRowHeight={trackRowHeight}
                />
              );
            }
            const { track, trackIndex } = row;
            const isAudible = isTrackAudible(track, displayProject);
            const visibleClips = filterClipsInViewport(
              clipsForTrackWithMovePreview(track, movePreviewByClipId),
              viewport.beatRange,
              alwaysKeepClipIds,
            );
            const draftRange =
              track.kind === "audio" &&
              audioGenerationDraft?.trackId === track.id
                ? audioGenerationDraft.barRange
                : null;
            const automationActive = isAutomationShown(automationUi, track.id);

            return (
              <ClipLaneTrackRow
                key={track.id}
                trackId={track.id}
                trackName={track.name}
                trackIndex={trackIndex}
                isAudible={isAudible}
                isSelected={selectedTrackIdSet.has(track.id)}
                isDragging={reorderPreview?.trackId === track.id}
                trackRowHeight={trackRowHeight}
                automationActive={automationActive}
                onRowPointerDown={(event) => handleRowPointerDown(event, track.id)}
                onRowContextMenuCapture={(event) =>
                  openLaneContextMenu(event, trackIndex, track.id)
                }
              >
                {draftRange && (
                  <AudioGenerationDraftRange
                    draftRange={draftRange}
                    pixelsPerBeat={pixelsPerBeat}
                    beatsPerBar={beatsPerBar}
                    projectLengthBars={project.lengthBars}
                    clipAreaRef={clipAreaRef}
                    onRangeChange={onAudioGenerationDraftRangeChange}
                    onDragComplete={suppressLaneClickAfterDraftDrag}
                  />
                )}
                {visibleClips.map((clip) => {
                  const isPreview = isPreviewOnlyClip(store, track.id, clip.id);
                  const displayClip = resolveDisplayClip(clip);
                  const isSelected = selectedClipIdSet.has(clip.id);
                  const clipSourceDurationBeats =
                    track.kind === "audio" && isSelected && !isPreview && !clip.locked
                      ? cachedSourceDurationBeats(clip as AudioClip, project.tempo)
                      : null;

                  return (
                    <ClipBlock
                      key={clip.id}
                      clip={displayClip}
                      contents={movePreviewByClipId?.get(clip.id)?.movedFrom ?? displayClip}
                      trackId={track.id}
                      trackKind={track.kind}
                      trackName={track.name}
                      trackAccentColor={resolveTrackAccentColor(track)}
                      isSelected={isSelected}
                      isDragging={movePreviewByClipId?.has(clip.id) ?? false}
                      isPreview={isPreview}
                      isLocked={clip.locked}
                      trackRowHeight={trackRowHeight}
                      pixelsPerBeat={pixelsPerBeat}
                      beatsToNextClip={beatsToNextClip(clip, visibleClips)}
                      tempoBpm={project.tempo}
                      cacheNamespace={waveformCacheNamespace}
                      projectMaxBeat={projectMaxBeat}
                      audioSnap={audioSnap}
                      audioSourceDurationBeats={clipSourceDurationBeats}
                      onClipElement={bindClipElement(clip.id)}
                      onClipPointerDown={handleClipPointerDown}
                      onClipDoubleClick={handleClipDoubleClickEvent}
                      onClipContextMenu={handleClipContextMenu}
                      onClipKeyDown={handleClipKeyDown}
                    />
                  );
                })}
                {track.kind === "audio" && (
                  <ClipCrossfades
                    clips={visibleClips as AudioClip[]}
                    pixelsPerBeat={pixelsPerBeat}
                  />
                )}
                {automationLane(track)}
              </ClipLaneTrackRow>
            );
          })}
        {viewport.bottomSpacerHeight > 0 && (
          <div
            key="track-spacer-bottom"
            className="editor-virtual-spacer"
            style={{ "--spacer-height": `${viewport.bottomSpacerHeight}px` }}
            data-track-spacer="bottom"
            data-track-index={viewport.rowRange.endIndex}
            aria-hidden
            onPointerDown={handleSpacerPointerDown}
            onContextMenu={handleSpacerContextMenu}
          />
        )}
        {isAutomationShown(automationUi, MASTER_CHANNEL_ID) && (
          <MasterLane trackRowHeight={trackRowHeight}>
            {automationLane(masterChannel(project))}
          </MasterLane>
        )}
        <ClipActionBar
          audioClipEdits={audioClipEdits}
          pixelsPerBeat={pixelsPerBeat}
          trackRowHeight={trackRowHeight}
          hidden={
            movePreviewByClipId !== null || marqueeRect !== null || reorderPreview !== null
          }
          onChatRequest={onChatRequest}
          onOpenDetails={onClipOpen}
        />
        <ClipContextMenu
          controller={clipMenuController}
          tracks={displayTracks}
          commands={commands}
          audioClipEdits={audioClipEdits}
          onSetColor={(trackId, clipId, color) => setClipColor(trackId, clipId, color)}
          onResetColor={(trackId, clipId) => setClipColor(trackId, clipId, null)}
        />
        <ClipLaneContextMenu
          controller={laneMenuController}
          tracks={displayTracks}
          beatsPerBar={beatsPerBar}
          projectLengthBars={project.lengthBars}
          selectedBarRange={project.selection.barRange}
          canPasteAt={commands.canPasteAt}
          onCreateEmptyMidiRegion={commands.createEmptyMidiRegion}
          onGenerateAudioHere={onGenerateAudioHere}
          onPaste={commands.pasteAt}
          onSelectAll={selectAllClipsOnTrack}
          onSetSelectionBarRange={setSelectionBarRange}
        />
        {marqueeRect && (
          <div
            className="editor-clip-marquee"
            style={{
              "--marquee-left": `${marqueeRect.left}px`,
              "--marquee-top": `${marqueeRect.top}px`,
              "--marquee-width": `${marqueeRect.width}px`,
              "--marquee-height": `${marqueeRect.height}px`,
            }}
            aria-hidden
            data-testid="clip-marquee"
          />
        )}
        <ClipLanePlayhead pixelsPerBeat={pixelsPerBeat} />
        {dropGuide && (
          <div
            className="editor-clip-drop-guide"
            style={{
              "--drop-left": `${dropGuide.startBeat * pixelsPerBeat}px`,
              "--drop-top": `${(dropGuide.rowIndex ?? displayRows.length) * trackRowHeight}px`,
              "--drop-height": `${trackRowHeight}px`,
            }}
            data-testid="sample-drop-guide"
            aria-hidden
          />
        )}
        <span className="sr-only" aria-live="polite">
          {displaySelectedClipIds.length} clip
          {displaySelectedClipIds.length === 1 ? "" : "s"} selected
        </span>
      </div>
    </div>
  );
}
