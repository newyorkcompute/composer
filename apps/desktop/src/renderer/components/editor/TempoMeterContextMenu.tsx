"use client";

import type { ComponentProps } from "react";
import { Pencil, Trash2 } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";

export type TempoMeterMenuTarget =
  | { kind: "tempo"; pointId: string; isOrigin: boolean }
  | { kind: "meter"; pointId: string; isOrigin: boolean }
  | { kind: "lane"; beat: number; bar: number };

type TempoMeterContextMenuProps = {
  controller: MenuController<TempoMeterMenuTarget>;
  finalFocus?: ComponentProps<typeof MenuContent>["finalFocus"];
  onEdit: (target: TempoMeterMenuTarget) => void;
  onDelete: (target: TempoMeterMenuTarget) => void;
  onAddTempoAtBeat: (beat: number) => void;
  onAddMeterAtBar: (bar: number) => void;
};

export function TempoMeterContextMenu({
  controller,
  finalFocus,
  onEdit,
  onDelete,
  onAddTempoAtBeat,
  onAddMeterAtBar,
}: TempoMeterContextMenuProps) {
  return (
    <Menu controller={controller}>
      <MenuContent<TempoMeterMenuTarget>
        side="bottom"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        finalFocus={finalFocus}
        className="min-w-44"
        aria-label="Tempo and meter actions"
        onContextMenu={(event) => event.preventDefault()}
      >
        {(state) => {
          const payload = state.payload;
          if (!payload) return null;

          if (payload.kind === "lane") {
            return (
              <>
                <MenuItem
                  value="add-tempo"
                  compact
                  onSelect={() => onAddTempoAtBeat(payload.beat)}
                >
                  Add tempo change at beat {payload.beat}
                </MenuItem>
                <MenuItem
                  value="add-meter"
                  compact
                  onSelect={() => onAddMeterAtBar(payload.bar)}
                >
                  Add meter change at bar {payload.bar + 1}
                </MenuItem>
              </>
            );
          }

          const isOrigin = payload.isOrigin;
          return (
            <>
              <MenuItem
                value="edit"
                compact
                onSelect={() => onEdit(payload)}
              >
                <MenuItemIcon>
                  <Pencil size={14} />
                </MenuItemIcon>
                Edit
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                value="delete"
                destructive
                compact
                disabled={isOrigin}
                onSelect={() => onDelete(payload)}
              >
                <MenuItemIcon>
                  <Trash2 size={14} />
                </MenuItemIcon>
                Delete
              </MenuItem>
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}