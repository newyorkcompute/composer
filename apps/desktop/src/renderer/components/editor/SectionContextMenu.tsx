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
} from "@composer/ui/components/menu";
import {
  planSectionInsertion,
  SECTION_COLOR_SWATCHES,
} from "@composer/song/section-edit";
import type { Bar, Section, SectionId } from "@composer/song";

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
                    compact
                    onSelect={() => onRename(section)}
                  >
                    Rename
                  </MenuItem>
                  <MenuGroup>
                    <MenuGroupLabel variant="caption">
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
                          swatch={color}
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
                    compact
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
                compact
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
