"use client";

import { useEffect, useState } from "react";

import { Checkbox } from "@composer/ui/components/checkbox";
import { SettingsRow } from "./SettingsParts";

export function ReportsSettingsSection() {
  const [isEnabled, setIsEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    void window.composer.reports.isEnabled().then(setIsEnabled);
  }, []);

  if (isEnabled === null) return null;

  const change = (next: boolean) => {
    setIsEnabled(next);
    void window.composer.reports.setEnabled(next);
  };

  return (
    <SettingsRow
      titleId="reports-settings-title"
      title="Share crash reports and usage counts"
      description="Tells us what breaks and which features get used. Never includes your songs, chats, file names or who you are."
      control={
        <Checkbox checked={isEnabled} aria-labelledby="reports-settings-title" onCheckedChange={change} />
      }
    />
  );
}
