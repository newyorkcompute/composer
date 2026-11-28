"use client";

import { Plus, Upload, FileAudio, ChevronDown, Cable } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
} from "@/components/ui/menu";

export function AddTrackMenu({
  importError,
  onAddMidiTrack,
  onAddAudioTrack,
  onAddAuxTrack,
  onImportMidi,
  onImportAudio,
}: {
  importError: string | null;
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
  onAddAuxTrack: () => void;
  onImportMidi: () => void;
  onImportAudio: () => void;
}) {
  const handleAction = (value: string) => {
    switch (value) {
      case "add-midi":
        onAddMidiTrack();
        break;
      case "import-midi":
        void onImportMidi();
        break;
      case "add-audio":
        onAddAudioTrack();
        break;
      case "import-audio":
        void onImportAudio();
        break;
      case "add-aux":
        onAddAuxTrack();
        break;
    }
  };

  return (
    <div
      className="editor-toolbar-group"
      role="group"
      aria-label="Track creation"
    >
      <Menu onAction={handleAction}>
        <MenuTrigger variant="ghost" size="sm" aria-label="Add track or import">
          <Plus size={14} aria-hidden />
          Add
          <ChevronDown size={14} className="opacity-60" aria-hidden />
        </MenuTrigger>
        <MenuContent align="start" className="w-56">
          <MenuGroup tight>
            <MenuGroupLabel variant="track" data-track-kind="midi">
              MIDI
            </MenuGroupLabel>
            <MenuItem value="add-midi">
              <MenuItemIcon>
                <Plus size={14} aria-hidden />
              </MenuItemIcon>
              <span>New MIDI track</span>
            </MenuItem>
            <MenuItem value="import-midi">
              <MenuItemIcon>
                <Upload size={14} aria-hidden />
              </MenuItemIcon>
              <span>Import MIDI…</span>
            </MenuItem>
          </MenuGroup>
          <MenuGroup tight>
            <MenuGroupLabel variant="track" data-track-kind="audio">
              Audio
            </MenuGroupLabel>
            <MenuItem value="add-audio">
              <MenuItemIcon>
                <Plus size={14} aria-hidden />
              </MenuItemIcon>
              <span>New audio track</span>
            </MenuItem>
            <MenuItem value="import-audio">
              <MenuItemIcon>
                <FileAudio size={14} aria-hidden />
              </MenuItemIcon>
              <span>Import audio…</span>
            </MenuItem>
          </MenuGroup>
          <MenuGroup tight>
            <MenuGroupLabel variant="track" data-track-kind="aux">
              Bus
            </MenuGroupLabel>
            <MenuItem value="add-aux">
              <MenuItemIcon>
                <Cable size={14} aria-hidden />
              </MenuItemIcon>
              <span>New aux track</span>
            </MenuItem>
          </MenuGroup>
        </MenuContent>
      </Menu>
      {importError && (
        <span className="editor-toolbar-status is-error" role="alert">
          {importError}
        </span>
      )}
    </div>
  );
}
