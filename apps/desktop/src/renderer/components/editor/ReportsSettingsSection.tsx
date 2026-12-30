"use client";

import { useEffect, useState } from "react";

import { Switch } from "@composer/ui/components/switch";
import { SettingsError, SettingsRow } from "./SettingsParts";

export function ReportsSettingsSection() {
  const [isEnabled, setIsEnabled] = useState<boolean | null>(null);
  const [isSaved, setIsSaved] = useState(true);

  useEffect(() => {
    void window.composer.reports.isEnabled().then(setIsEnabled);
  }, []);

  if (isEnabled === null) return null;

  const change = (next: boolean) => {
    setIsEnabled(next);
    window.composer.reports.setEnabled(next).then(
      () => setIsSaved(true),
      () => setIsSaved(false),
    );
  };

  return (
    <SettingsRow
      titleId="reports-settings-title"
      title="Share crash reports and usage counts"
      description="Tells us what breaks, which features get used and whether people come back. Never includes your songs, chats, file names or who you are."
      control={
        <Switch checked={isEnabled} aria-labelledby="reports-settings-title" onCheckedChange={change} />
      }
    >
      {!isSaved && (
        <SettingsError>
          Could not save this choice, so it lasts only until you close Composer. Change it again to retry.
        </SettingsError>
      )}
    </SettingsRow>
  );
}
