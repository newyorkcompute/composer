"use client";

import { Plus } from "lucide-react";
import { EditorButton } from "@/components/ui/editor-chrome";
import type { DeviceChannel } from "@composer/song";
import { insertLabel, setInsertBypass } from "@composer/song/track-inserts";
import { AddDeviceMenu } from "../devices/AddDeviceMenu";
import type { InsertEditing } from "../devices/useInsertEditing";

/** The names of a channel's devices, each with a switch. A name opens the devices. */
export function StripDevices({
  channel,
  editing,
  onOpen,
}: {
  channel: DeviceChannel;
  editing: InsertEditing;
  onOpen: () => void;
}) {
  return (
    <>
      {editing.inserts.map((insert) => {
        const label = insertLabel(insert);
        const isOn = !insert.bypass;
        return (
          <div key={insert.id} className="editor-mixer-device" data-on={isOn}>
            <EditorButton
              editor="mixer-device-power"
              disabled={channel.locked}
              onClick={() => editing.commit(setInsertBypass(editing.inserts, insert.id, isOn))}
              aria-pressed={isOn}
              aria-label={`${label} on`}
              title={isOn ? "Turn off" : "Turn on"}
            />
            <EditorButton
              editor="mixer-device-name"
              onClick={onOpen}
              aria-label={`Open ${label}`}
              title={`Open ${label}`}
            >
              {label}
            </EditorButton>
          </div>
        );
      })}
      <AddDeviceMenu channel={channel} editing={editing} label={`Add device to ${channel.name}`}>
        <Plus size={12} aria-hidden />
      </AddDeviceMenu>
    </>
  );
}
