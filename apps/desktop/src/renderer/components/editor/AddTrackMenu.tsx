"use client";

import { Group, Plus, Upload, FileAudio, ChevronDown } from "lucide-react";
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
  onAddMidiTrack,
  onAddAudioTrack,
  onImportMidi,
  onImportAudio,
  onGroupTracks,
}: {
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
  onImportMidi: () => void;
  onImportAudio: () => void;
  /** Left out while there are no tracks. */
  onGroupTracks?: () => void;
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
      case "group-tracks":
        onGroupTracks?.();
        break;
    }
  };

  return (
    <Menu onAction={handleAction}>
      <MenuTrigger variant="secondary" size="sm" aria-label="Add track or import">
        <Plus size={14} aria-hidden />
        Add track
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
          <MenuGroupLabel>Mix</MenuGroupLabel>
          <MenuItem value="group-tracks" disabled={!onGroupTracks}>
            <MenuItemIcon>
              <Group size={14} aria-hidden />
            </MenuItemIcon>
            <span>Group tracks…</span>
          </MenuItem>
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
