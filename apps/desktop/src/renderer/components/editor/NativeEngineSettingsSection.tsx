"use client";

import { useEffect, useState } from "react";

import { Checkbox } from "@composer/ui/components/checkbox";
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
      title="New audio engine"
      description="Plays big songs more smoothly, and lets them use VST3 plugins such as Serum. If songs don’t play right, turn it off and press Play again."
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
