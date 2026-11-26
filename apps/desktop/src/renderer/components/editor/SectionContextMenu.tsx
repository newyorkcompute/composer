"use client";

import type { ComponentProps } from "react";
import { Palette, Plus, Trash2 } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  type MenuController,
} from "@/components/ui/menu";
import {
  planSectionInsertion,
  SECTION_COLOR_SWATCHES,
} from "@/lib/editor/section-edit";
import type { Bar, Section, SectionId } from "@/lib/project";

export type SectionContextMenuPayload = {
  sectionId: SectionId | null;
  clickedBar: Bar;
};

type SectionContextMenuProps = {
  controller: MenuController<SectionContextMenuPayload>;
  sections: readonly Section[];
  projectLengthBars: number;
  finalFocus?: ComponentProps<typeof MenuContent>["finalFocus"];
  onRename: (section: Section) => void;
  onSetColor: (sectionId: SectionId, color: string) => void;
  onDelete: (sectionId: SectionId) => void;
  onAddSectionHere: (clickedBar: Bar) => void;
};

export function SectionContextMenu({
  controller,
  sections,
  projectLengthBars,
  finalFocus,
  onRename,
  onSetColor,
  onDelete,
  onAddSectionHere,
}: SectionContextMenuProps) {
  return (
    <Menu controller={controller}>
      <MenuContent<SectionContextMenuPayload>
        side="bottom"
        align="start"
        sideOffset={2}
        collisionPadding={8}
        finalFocus={finalFocus}
        className="min-w-44"
        aria-label="Section actions"
        onContextMenu={(event) => event.preventDefault()}
      >
        {(state) => {
          const payload = state.payload;
          if (!payload) return null;
          const section = payload.sectionId
            ? sections.find((candidate) => candidate.id === payload.sectionId)
            : undefined;
          const canInsertHere =
            planSectionInsertion(sections, projectLengthBars, payload.clickedBar) !==
            null;

          return (
            <>
              {section ? (
                <>
                  <MenuItem
                    value="rename"
                    className="py-1.5"
                    onSelect={() => onRename(section)}
                  >
                    Rename
                  </MenuItem>
                  <MenuGroup>
                    <MenuGroupLabel className="flex items-center gap-1.5 px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground">
                      <Palette size={12} aria-hidden />
                      Color
                    </MenuGroupLabel>
                    <div className="grid grid-cols-4 gap-1 px-1.5 pb-1.5">
                      {SECTION_COLOR_SWATCHES.map((color) => (
                        <MenuItem
                          key={color}
                          value={`color:${color}`}
                          label={`Set section color ${color}`}
                          aria-label={`Set section color ${color}`}
                          className="h-5 min-h-0 justify-center rounded-[3px] border border-white/20 p-0 data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-offset-1 data-highlighted:ring-offset-popover"
                          style={{ backgroundColor: color }}
                          onSelect={() => onSetColor(section.id, color)}
                        >
                          <span className="sr-only">
                            Set section color {color}
                          </span>
                        </MenuItem>
                      ))}
                    </div>
                  </MenuGroup>
                  <MenuItem
                    value="delete"
                    destructive
                    className="py-1.5"
                    onSelect={() => onDelete(section.id)}
                  >
                    <MenuItemIcon>
                      <Trash2 size={12} aria-hidden />
                    </MenuItemIcon>
                    Delete
                  </MenuItem>
                  <MenuSeparator />
                </>
              ) : null}
              <MenuItem
                value="add-section"
                disabled={!canInsertHere}
                className="py-1.5"
                onSelect={() => onAddSectionHere(payload.clickedBar)}
              >
                <MenuItemIcon>
                  <Plus size={12} aria-hidden />
                </MenuItemIcon>
                Add Section Here
              </MenuItem>
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}
