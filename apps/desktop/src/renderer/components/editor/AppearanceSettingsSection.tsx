"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@composer/ui/components/select-field";
import {
  APPEARANCES,
  appearanceSchema,
  type Appearance,
} from "../../../shared/appearance";
import { SettingsRow } from "./SettingsParts";

const APPEARANCE_LABELS: Record<Appearance, string> = {
  dark: "Dark",
  light: "Light",
  system: "Match system",
};

export function AppearanceSettingsSection() {
  const [appearance, setAppearance] = useState<Appearance>("dark");

  useEffect(() => {
    void window.composer.settings.getAppearance().then(setAppearance);
  }, []);

  const select = (value: string) => {
    const next = appearanceSchema.parse(value);
    setAppearance(next);
    void window.composer.settings.setAppearance(next);
  };

  return (
    <SettingsRow
      titleId="appearance-settings-title"
      title="Appearance"
      description="Match system switches between light and dark with your computer."
      control={
        <SelectField
          value={appearance}
          aria-labelledby="appearance-settings-title"
          onValueChange={select}
        >
          {APPEARANCES.map((option) => (
            <option key={option} value={option}>
              {APPEARANCE_LABELS[option]}
            </option>
          ))}
        </SelectField>
      }
    />
  );
}
