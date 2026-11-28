"use client";

import { useCallback, useState } from "react";
import { PianoRoll } from "./PianoRoll";
import { ScoreEditor } from "./score/ScoreEditor";
import {
  readStoredMidiDetailView,
  writeStoredMidiDetailView,
  type MidiDetailView,
} from "./midi-detail-view";

export type MidiEditorProps = {
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  panelHeight: number;
  onPanelHeightPreview: (height: number) => void;
  onPanelHeightChange: (height: number) => void;
  panelHeightBounds: {
    min: number;
    max: number;
    default: number;
  };
  onExportMusicXml: () => void;
  onImportMusicXml: () => void;
};

export function MidiEditor({
  collapsed,
  onCollapsedChange,
  panelHeight,
  onPanelHeightPreview,
  onPanelHeightChange,
  panelHeightBounds,
  onExportMusicXml,
  onImportMusicXml,
}: MidiEditorProps) {
  const [detailView, setDetailView] = useState<MidiDetailView>(() =>
    readStoredMidiDetailView(),
  );

  const handleDetailViewChange = useCallback((view: MidiDetailView) => {
    setDetailView(view);
    writeStoredMidiDetailView(view);
  }, []);

  const showScore = detailView === "score";

  return (
    <>
      <div hidden={showScore} inert={showScore || undefined}>
        <PianoRoll
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
          panelHeight={panelHeight}
          onPanelHeightPreview={onPanelHeightPreview}
          onPanelHeightChange={onPanelHeightChange}
          panelHeightBounds={panelHeightBounds}
          detailView={detailView}
          onDetailViewChange={handleDetailViewChange}
        />
      </div>
      <div hidden={!showScore} inert={!showScore || undefined}>
        <ScoreEditor
          collapsed={collapsed}
          onCollapsedChange={onCollapsedChange}
          panelHeight={panelHeight}
          onPanelHeightPreview={onPanelHeightPreview}
          onPanelHeightChange={onPanelHeightChange}
          panelHeightBounds={panelHeightBounds}
          detailView={detailView}
          onDetailViewChange={handleDetailViewChange}
          onExportMusicXml={onExportMusicXml}
          onImportMusicXml={onImportMusicXml}
        />
      </div>
    </>
  );
}
