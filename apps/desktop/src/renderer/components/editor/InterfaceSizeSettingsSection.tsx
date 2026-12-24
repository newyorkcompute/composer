"use client";

import { useEffect, useState } from "react";

import { SelectField } from "@/components/ui/select-field";
import {
  INTERFACE_SIZES,
  interfaceSizeSchema,
  type InterfaceSize,
} from "../../../shared/interface-size";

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
    <section
      className="rounded-lg border border-border bg-black/15 p-4"
      aria-labelledby="interface-size-settings-title"
    >
      <h2 id="interface-size-settings-title" className="text-sm font-medium">
        Interface size
      </h2>
      <p className="mt-1 mb-3 text-xs leading-relaxed text-muted-foreground">
        Makes all text and controls larger or smaller.
      </p>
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
    </section>
  );
}
