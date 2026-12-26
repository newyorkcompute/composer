"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@composer/ui/components/select-field";
import {
  INTERFACE_SIZES,
  interfaceSizeSchema,
  type InterfaceSize,
} from "../../../shared/interface-size";
import { SettingsRow } from "./SettingsParts";

export function InterfaceSizeSettingsSection() {
  const [size, setSize] = useState<InterfaceSize>(100);

  useEffect(() => {
    const refresh = () => void window.composer.settings.getInterfaceSize().then(setSize);
    refresh();
    // The View menu changes the size too, which resizes the page.
    window.addEventListener("resize", refresh);
    return () => window.removeEventListener("resize", refresh);
  }, []);

  const select = (value: string) => {
    const next = interfaceSizeSchema.parse(Number(value));
    setSize(next);
    void window.composer.settings.setInterfaceSize(next);
  };

  return (
    <SettingsRow
      titleId="interface-size-settings-title"
      title="Interface size"
      description="Makes all text and controls larger or smaller."
      control={
        <SelectField
          value={String(size)}
          aria-labelledby="interface-size-settings-title"
          onValueChange={select}
        >
          {INTERFACE_SIZES.map((option) => (
            <option key={option} value={option}>
              {`${option}%`}
            </option>
          ))}
        </SelectField>
      }
    />
  );
}
