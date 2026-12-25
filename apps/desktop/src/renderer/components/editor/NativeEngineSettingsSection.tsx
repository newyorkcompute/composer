"use client";

import { useEffect, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { setNativeEngineEnabled } from "@/lib/audio/audio-engine";
import type { NativeEngineSetting } from "../../../shared/native-engine";
import { SettingsRow } from "./SettingsParts";

/** Shown only on computers that have the engine. */
export function NativeEngineSettingsSection() {
  const [setting, setSetting] = useState<NativeEngineSetting | null>(null);

  useEffect(() => {
    void window.composer.nativeEngine.getSetting().then(setSetting);
  }, []);

  if (!setting?.isAvailable) return null;

  const setEnabled = (isEnabled: boolean) => {
    setSetting({ ...setting, isEnabled });
    setNativeEngineEnabled(isEnabled);
    void window.composer.nativeEngine.setEnabled(isEnabled);
  };

  return (
    <SettingsRow
      titleId="native-engine-settings-title"
      title="New audio engine (early test)"
      description="Lets MIDI tracks use VST3 instruments, such as Serum. Songs with built-in instruments, automation, shared effects, or devices such as EQ, compressor, limiter, gate, filter, reverb and delay still play through the current engine, without plugins."
      control={
        <Checkbox
          checked={setting.isEnabled}
          aria-labelledby="native-engine-settings-title"
          onCheckedChange={setEnabled}
        />
      }
    />
  );
}
