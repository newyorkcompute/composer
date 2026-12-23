"use client";

import { ChevronDown } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";
import {
  useArrangementSession,
  type SnapMode,
} from "@/hooks/useArrangementSession";

const SNAP_OPTIONS: { mode: SnapMode; label: string; description: string }[] = [
  { mode: "bar", label: "Bar", description: "Snap to bar lines" },
  { mode: "beat", label: "Beat", description: "Snap to beats" },
  { mode: "quarter-beat", label: "1/4", description: "Snap to 1/4 beat" },
  { mode: "off", label: "Off", description: "No snap" },
];

export function SnapMenu() {
  const { snapMode, setSnapMode } = useArrangementSession();
  const activeSnap =
    SNAP_OPTIONS.find((option) => option.mode === snapMode) ?? SNAP_OPTIONS[1]!;

  return (
    <Menu>
      <MenuTrigger
        variant="ghost"
        size="sm"
        aria-label={`Snap grid: ${activeSnap.label}`}
      >
        Snap {activeSnap.label}
        <ChevronDown size={14} className="opacity-60" aria-hidden />
      </MenuTrigger>
      <MenuContent align="start" className="w-44" aria-label="Snap grid">
        <MenuRadioGroup
          name="snap-grid"
          value={snapMode}
          onValueChange={(next) => setSnapMode(next as SnapMode)}
          tight
        >
          {SNAP_OPTIONS.map((option) => (
            <MenuRadioItem
              key={option.mode}
              value={option.mode}
              label={option.label}
              closeOnSelect
            >
              <span className="flex flex-col items-start gap-0.5">
                <span>{option.label}</span>{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {option.description}
                </span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
