"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { closeMicrophone, openMicrophone, readMicrophone } from "@/lib/audio/microphone";
import {
  getRecordingInputId,
  listRecordingInputs,
  setRecordingInputId,
} from "@/lib/audio/recording-input";
import { InputLevelMeter } from "./InputLevelMeter";

const SYSTEM_DEFAULT = "";

/** Opens the microphone only when asked, since macOS then shows that it is in use. */
function InputLevelCheck({ inputId }: { inputId: string }) {
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isChecking) return;
    let stream: MediaStream | undefined;
    let cancelled = false;
    const open = async () => {
      try {
        stream = await openMicrophone();
        if (cancelled) closeMicrophone(stream);
        else readMicrophone(stream);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "Could not open the microphone.");
        setIsChecking(false);
      }
    };
    void open();
    return () => {
      cancelled = true;
      if (stream) closeMicrophone(stream);
    };
  }, [isChecking, inputId]);

  return (
    <div className="mt-3 grid gap-2">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => {
            setError(null);
            setIsChecking((checking) => !checking);
          }}
        >
          {isChecking ? "Stop" : "Check level"}
        </Button>
        {isChecking && <InputLevelMeter className="editor-settings-input-level" />}
      </div>
      {isChecking && (
        <p className="text-xs text-muted-foreground">
          Play as loud as you will when recording. If the end turns red, turn your input down.
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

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
      <InputLevelCheck inputId={selectedId} />
    </section>
  );
}
