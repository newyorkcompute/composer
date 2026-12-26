"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { SelectField } from "@composer/ui/components/select-field";
import { closeMicrophone, openMicrophone, readMicrophone } from "@/lib/audio/microphone";
import {
  getRecordingInputId,
  listRecordingInputs,
  setRecordingInputId,
} from "@/lib/audio/recording-input";
import { InputLevelMeter } from "./InputLevelMeter";
import { SettingsError, SettingsGroup, SettingsRow } from "./SettingsParts";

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
    <SettingsRow
      titleId="input-level-settings-title"
      title="Input level"
      description="Play as loud as you will when recording. If the end of the meter turns red, turn your input down."
      control={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setError(null);
            setIsChecking((checking) => !checking);
          }}
        >
          {isChecking ? "Stop" : "Check level"}
        </Button>
      }
    >
      {isChecking && <InputLevelMeter className="editor-settings-input-level" />}
      {error && <SettingsError>{error}</SettingsError>}
    </SettingsRow>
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
    <SettingsGroup>
      <SettingsRow
        titleId="microphone-settings-title"
        title="Microphone"
        description="Wear headphones, so the microphone doesn't pick up the song."
        control={
          <SelectField
            value={selectedId}
            className="max-w-56"
            aria-labelledby="microphone-settings-title"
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
        }
      />
      <InputLevelCheck inputId={selectedId} />
    </SettingsGroup>
  );
}
