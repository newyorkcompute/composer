"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@/components/ui/select-field";
import {
  APPEARANCES,
  appearanceSchema,
  type Appearance,
} from "../../../shared/appearance";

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
    <section
      className="rounded-lg border border-border bg-well p-4"
      aria-labelledby="appearance-settings-title"
    >
      <h2 id="appearance-settings-title" className="text-sm font-medium">
        Appearance
      </h2>
      <p className="mt-1 mb-3 text-xs leading-relaxed text-muted-foreground">
        Match system switches between light and dark with your computer.
      </p>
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
    </section>
  );
}
