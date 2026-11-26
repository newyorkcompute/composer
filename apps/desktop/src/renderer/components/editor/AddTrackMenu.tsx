"use client";

import { Plus, Upload, FileAudio, ChevronDown } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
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
  onImportMidi,
  onImportAudio,
}: {
  importError: string | null;
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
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
    }
  };

  return (
    <div
      className="editor-toolbar-group editor-toolbar-group-tracks"
      role="group"
      aria-label="Track creation"
    >
      <Menu onAction={handleAction}>
        <MenuTrigger
          className={buttonVariants({ variant: "ghost", size: "sm" })}
          aria-label="Add track or import"
        >
          <Plus size={14} aria-hidden />
          Add
          <ChevronDown size={14} className="opacity-60" aria-hidden />
        </MenuTrigger>
        <MenuContent align="start" className="w-56">
          <MenuGroup className="flex flex-col gap-0.5">
            <MenuGroupLabel
              className="editor-track-menu-heading"
              data-track-kind="midi"
            >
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
          <MenuGroup className="flex flex-col gap-0.5">
            <MenuGroupLabel
              className="editor-track-menu-heading"
              data-track-kind="audio"
            >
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
