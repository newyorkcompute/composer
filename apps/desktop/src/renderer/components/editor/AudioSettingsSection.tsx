"use client";

import { useEffect, useState } from "react";

import { Button } from "@composer/ui/components/button";
import { closeMicrophone, openMicrophone, readMicrophone } from "@/lib/audio/microphone";
import { getRecordingInputId, setRecordingInputId } from "@/lib/audio/recording-input";
import { getSoundOutputId, setSoundOutputId } from "@/lib/audio/sound-output";
import { AudioDeviceSelect } from "./AudioDeviceSelect";
import { InputLevelMeter } from "./InputLevelMeter";
import { SettingsError, SettingsGroup, SettingsRow } from "./SettingsParts";

/** Opens the microphone only when asked, since macOS then shows that it is in use. */
function InputLevelCheck({ inputId }: { inputId: string | null }) {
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

export function AudioSettingsSection() {
  const [outputId, setOutputId] = useState(getSoundOutputId);
  const [inputId, setInputId] = useState(getRecordingInputId);

  return (
    <SettingsGroup>
      <SettingsRow
        titleId="sound-output-settings-title"
        title="Sound output"
        description="Where you hear Composer, such as your headphones or audio interface."
        control={
          <AudioDeviceSelect
            kind="audiooutput"
            chosenId={outputId}
            labelledBy="sound-output-settings-title"
            onChoose={(deviceId) => {
              setSoundOutputId(deviceId);
              setOutputId(deviceId);
            }}
          />
        }
      />
      <SettingsRow
        titleId="microphone-settings-title"
        title="Microphone"
        description="Wear headphones, so the microphone doesn't pick up the song."
        control={
          <AudioDeviceSelect
            kind="audioinput"
            chosenId={inputId}
            labelledBy="microphone-settings-title"
            onChoose={(deviceId) => {
              setRecordingInputId(deviceId);
              setInputId(deviceId);
            }}
          />
        }
      />
      <InputLevelCheck inputId={inputId} />
    </SettingsGroup>
  );
}
