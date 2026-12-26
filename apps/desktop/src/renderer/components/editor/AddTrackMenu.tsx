"use client";

import { Group, Plus, Share2, Upload, FileAudio, ChevronDown } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { TrackKindLabel } from "@/components/ui/editor-overlays";
import { SHARED_EFFECT_TYPES } from "@composer/song";
import { TRACK_INSERT_LABELS } from "@composer/song/track-inserts";

export function AddTrackMenu({
  onAddMidiTrack,
  onAddAudioTrack,
  onImportMidi,
  onImportAudio,
  hasTracks,
  onGroupTracks,
  onAddSharedEffect,
}: {
  onAddMidiTrack: () => void;
  onAddAudioTrack: () => void;
  onImportMidi: () => void | Promise<void>;
  onImportAudio: () => void | Promise<void>;
  /** Groups and shared effects need tracks to work on. */
  hasTracks: boolean;
  onGroupTracks: () => void;
  onAddSharedEffect: (type: (typeof SHARED_EFFECT_TYPES)[number]) => void;
}) {
  return (
    <Menu>
      <MenuTrigger variant="secondary" size="sm" aria-label="Add track or import">
        <Plus size={14} aria-hidden />
        Add track
        <ChevronDown size={14} className="opacity-60" aria-hidden />
      </MenuTrigger>
      <MenuContent align="start" className="w-56">
        <MenuGroup tight>
          <TrackKindLabel data-track-kind="midi">
            MIDI
          </TrackKindLabel>
          <MenuItem onClick={onAddMidiTrack}>
            <MenuItemIcon>
              <Plus size={14} aria-hidden />
            </MenuItemIcon>
            <span>New MIDI track</span>
          </MenuItem>
          <MenuItem onClick={() => void onImportMidi()}>
            <MenuItemIcon>
              <Upload size={14} aria-hidden />
            </MenuItemIcon>
            <span>Import MIDI…</span>
          </MenuItem>
        </MenuGroup>
        <MenuGroup tight>
          <TrackKindLabel data-track-kind="audio">
            Audio
          </TrackKindLabel>
          <MenuItem onClick={onAddAudioTrack}>
            <MenuItemIcon>
              <Plus size={14} aria-hidden />
            </MenuItemIcon>
            <span>New audio track</span>
          </MenuItem>
          <MenuItem onClick={() => void onImportAudio()}>
            <MenuItemIcon>
              <FileAudio size={14} aria-hidden />
            </MenuItemIcon>
            <span>Import audio…</span>
          </MenuItem>
        </MenuGroup>
        <MenuGroup tight>
          <TrackKindLabel>Mix</TrackKindLabel>
          <MenuItem disabled={!hasTracks} onClick={onGroupTracks}>
            <MenuItemIcon>
              <Group size={14} aria-hidden />
            </MenuItemIcon>
            <span>Group tracks…</span>
          </MenuItem>
          {SHARED_EFFECT_TYPES.map((type) => (
            <MenuItem
              key={type}
              value={type}
              disabled={!hasTracks}
              onClick={() => onAddSharedEffect(type)}
            >
              <MenuItemIcon>
                <Share2 size={14} aria-hidden />
              </MenuItemIcon>
              <span>Shared {TRACK_INSERT_LABELS[type].toLowerCase()}</span>
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
