"use client";

import { ChevronDown } from "lucide-react";
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { useArrangementSession } from "@/hooks/useArrangementSession";
import { useProjectContent } from "@/hooks/useProjectStore";
import { SNAP_GRIDS, snapModesFor, type SnapMode } from "@composer/song/snap-grid";

export function SnapMenu() {
  const { snapMode, setSnapMode } = useArrangementSession();
  const { project } = useProjectContent();

  return (
    <Menu>
      <MenuTrigger variant="ghost" size="sm">
        Snap {SNAP_GRIDS[snapMode].label}
        <ChevronDown size={14} className="opacity-60" aria-hidden />
      </MenuTrigger>
      <MenuContent align="start" className="w-44" aria-label="Snap grid">
        <MenuRadioGroup
          name="snap-grid"
          value={snapMode}
          onValueChange={(next) => setSnapMode(next as SnapMode)}
          tight
        >
          {snapModesFor(project.timeSignature).map((mode) => (
            <MenuRadioItem
              key={mode}
              value={mode}
              label={SNAP_GRIDS[mode].label}
              closeOnSelect
            >
              <span className="flex flex-col items-start gap-0.5">
                <span>{SNAP_GRIDS[mode].label}</span>{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {SNAP_GRIDS[mode].description}
                </span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
