"use client";

import { useState } from "react";
import { Plus, Upload, FileAudio, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function AddTrackMenu({
  importError,
  onAddMidiTrack,
  onAddAudioTrack,
  onImportMidi,
  onImportAudio,
}: {
  importError: string | null;
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
  onImportMidi: () => void;
  onImportAudio: () => void;
}) {
  const [addTrackMenuOpen, setAddTrackMenuOpen] = useState(false);

  return (
    <div className="editor-toolbar-group editor-toolbar-group-tracks" role="group" aria-label="Track creation">
      <Popover open={addTrackMenuOpen} onOpenChange={setAddTrackMenuOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Add track or import"
          >
            <Plus size={14} />
            Add
            <ChevronDown size={14} className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-56 p-1">
          <div className="flex flex-col gap-0.5">
            <p className="editor-track-menu-heading" data-track-kind="midi">
              MIDI
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto justify-start gap-2 py-2"
              onClick={() => {
                setAddTrackMenuOpen(false);
                onAddMidiTrack();
              }}
            >
              <Plus size={14} />
              <span>New MIDI track</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto justify-start gap-2 py-2"
              onClick={() => {
                setAddTrackMenuOpen(false);
                void onImportMidi();
              }}
            >
              <Upload size={14} />
              <span>Import MIDI…</span>
            </Button>
            <p className="editor-track-menu-heading" data-track-kind="audio">
              Audio
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto justify-start gap-2 py-2"
              onClick={() => {
                setAddTrackMenuOpen(false);
                onAddAudioTrack();
              }}
            >
              <Plus size={14} />
              <span>New audio track</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-auto justify-start gap-2 py-2"
              onClick={() => {
                setAddTrackMenuOpen(false);
                void onImportAudio();
              }}
            >
              <FileAudio size={14} />
              <span>Import audio…</span>
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {importError && (
        <span className="editor-toolbar-status is-error" role="alert">
          {importError}
        </span>
      )}
    </div>
  );
}
