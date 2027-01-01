"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@composer/ui/components/select-field";
import { listAudioDevices, onAudioDevicesChange } from "@/lib/audio/audio-devices";

const SYSTEM_DEFAULT = "";

interface AudioDeviceSelectProps {
  kind: "audioinput" | "audiooutput";
  /** Null is the system default. */
  chosenId: string | null;
  labelledBy: string;
  onChoose: (deviceId: string | null) => void;
}

/** Picks a microphone or speakers, and follows what is plugged in. */
export function AudioDeviceSelect({
  kind,
  chosenId,
  labelledBy,
  onChoose,
}: AudioDeviceSelectProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      listAudioDevices(kind).then(
        (next) => {
          if (!cancelled) setDevices(next);
        },
        () => {
          if (!cancelled) setDevices([]);
        },
      );
    };
    refresh();
    const stopListening = onAudioDevicesChange(refresh);
    return () => {
      cancelled = true;
      stopListening();
    };
  }, [kind]);

  const isDisconnected =
    devices !== null &&
    chosenId !== null &&
    devices.every(({ deviceId }) => deviceId !== chosenId);

  return (
    <SelectField
      value={chosenId ?? SYSTEM_DEFAULT}
      className="max-w-56"
      aria-labelledby={labelledBy}
      onValueChange={(value) => onChoose(value === SYSTEM_DEFAULT ? null : value)}
    >
      <option value={SYSTEM_DEFAULT}>System default</option>
      {devices?.map(({ deviceId, label }) => (
        <option key={deviceId} value={deviceId}>
          {label || "Unnamed device"}
        </option>
      ))}
      {isDisconnected && <option value={chosenId}>Not connected</option>}
    </SelectField>
  );
}
