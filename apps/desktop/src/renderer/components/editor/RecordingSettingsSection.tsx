"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@/components/ui/select-field";
import {
  getRecordingInputId,
  listRecordingInputs,
  setRecordingInputId,
} from "@/lib/audio/recording-input";

const SYSTEM_DEFAULT = "";

export function RecordingSettingsSection() {
  const [inputs, setInputs] = useState<MediaDeviceInfo[] | null>(null);
  const [selectedId, setSelectedId] = useState(
    () => getRecordingInputId() ?? SYSTEM_DEFAULT,
  );

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      listRecordingInputs().then(
        (next) => {
          if (!cancelled) setInputs(next);
        },
        () => {
          if (!cancelled) setInputs([]);
        },
      );
    };
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => {
      cancelled = true;
      navigator.mediaDevices.removeEventListener("devicechange", refresh);
    };
  }, []);

  const select = (deviceId: string) => {
    setRecordingInputId(deviceId === SYSTEM_DEFAULT ? null : deviceId);
    setSelectedId(deviceId);
  };

  const isDisconnected =
    inputs !== null &&
    selectedId !== SYSTEM_DEFAULT &&
    inputs.every(({ deviceId }) => deviceId !== selectedId);

  return (
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="recording-settings-title"
    >
      <h2 id="recording-settings-title" className="text-sm font-medium">
        Recording
      </h2>
      <p className="mt-1 mb-3 text-xs leading-relaxed text-muted-foreground">
        Wear headphones, so the microphone doesn&apos;t pick up the song.
      </p>
      <SelectField
        value={selectedId}
        aria-label="Microphone"
        onValueChange={select}
      >
        <option value={SYSTEM_DEFAULT}>System default</option>
        {inputs?.map(({ deviceId, label }) => (
          <option key={deviceId} value={deviceId}>
            {label || "Unnamed microphone"}
          </option>
        ))}
        {isDisconnected && <option value={selectedId}>Not connected</option>}
      </SelectField>
    </section>
  );
}
