"use client";

import { useRef, useState } from "react";
import { Undo2 } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { toast } from "@composer/ui/components/toast";
import type { ReplyTrackRestores } from "@/hooks/useChatPanelViewModel";
import type { TrackRestore } from "@/lib/agent/track-edits";

type Tracks = TrackRestore[] | "loading" | "gone";

/** Takes one track back to before a reply, and leaves what the reply did to the others. */
export function ChatRestoreTrack({ disabled, load, restore }: ReplyTrackRestores) {
  const [tracks, setTracks] = useState<Tracks>("loading");
  const openCountRef = useRef(0);

  const loadTracks = async () => {
    const openCount = (openCountRef.current += 1);
    setTracks("loading");
    const loaded = await load();
    if (openCount === openCountRef.current) setTracks(loaded ?? "gone");
  };
  const handleRestore = async ({ trackId, name }: TrackRestore) => {
    if (await restore(trackId)) toast.success(`Restored ${name}`);
  };

  return (
    <Menu onOpenChange={(open) => open && void loadTracks()}>
      <MenuTrigger variant="quiet" size="xs" disabled={disabled}>
        <Undo2 data-icon="inline-start" />
        Restore a track
      </MenuTrigger>
      <MenuContent align="start" className="max-w-64">
        <MenuGroup>
          <MenuGroupLabel variant="caption">To before this reply</MenuGroupLabel>
          <TrackItems tracks={tracks} disabled={disabled} onRestore={(track) => void handleRestore(track)} />
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}

function TrackItems({
  tracks,
  disabled,
  onRestore,
}: {
  tracks: Tracks;
  disabled: boolean;
  onRestore: (track: TrackRestore) => void;
}) {
  if (tracks === "loading") return <MenuItem disabled>Loading…</MenuItem>;
  if (tracks === "gone") return <MenuItem disabled>That version of the song is missing.</MenuItem>;
  if (tracks.length === 0) return <MenuItem disabled>Nothing left to restore</MenuItem>;
  return tracks.map((track) => (
    <MenuItem
      key={track.trackId}
      compact
      stack
      disabled={disabled || !track.canRestore}
      onSelect={() => onRestore(track)}
    >
      <span className="max-w-full wrap-anywhere">{track.name}</span>{" "}
      {track.note && (
        <span className="text-xs font-normal text-pretty text-muted-foreground">{track.note}</span>
      )}
    </MenuItem>
  ));
}
