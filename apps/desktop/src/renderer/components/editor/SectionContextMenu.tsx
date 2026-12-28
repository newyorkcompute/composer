"use client";

import type { ComponentProps } from "react";
import { Palette } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  type MenuController,
} from "@composer/ui/components/menu";
import {
  planSectionInsertion,
  SECTION_COLOR_SWATCHES,
} from "@composer/song/section-edit";
import type { Bar, Section, SectionId } from "@composer/song";
import { DeleteBarsItem, InsertBarsMenu } from "./BarMenuItems";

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
  onDuplicate: (section: Section) => void;
  /** The music stays. */
  onDeleteLabel: (sectionId: SectionId) => void;
  onDeleteWithMusic: (section: Section) => void;
  onAddSectionHere: (clickedBar: Bar) => void;
};

export function SectionContextMenu({
  controller,
  sections,
  projectLengthBars,
  finalFocus,
  onRename,
  onSetColor,
  onDuplicate,
  onDeleteLabel,
  onDeleteWithMusic,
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
                  <MenuItem value="rename" compact onSelect={() => onRename(section)}>
                    Rename
                  </MenuItem>
                  <MenuItem
                    value="duplicate"
                    shortcut="mod+d"
                    compact
                    onSelect={() => onDuplicate(section)}
                  >
                    Duplicate with Music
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
                  <MenuSeparator />
                </>
              ) : null}
              <MenuItem
                value="add-section"
                disabled={!canInsertHere}
                compact
                onSelect={() => onAddSectionHere(payload.clickedBar)}
              >
                Add Section Here
              </MenuItem>
              <InsertBarsMenu atBar={payload.clickedBar} />
              <MenuSeparator />
              {section ? (
                <>
                  <MenuItem
                    value="delete-label"
                    shortcut="backspace"
                    compact
                    onSelect={() => onDeleteLabel(section.id)}
                  >
                    Delete Label
                  </MenuItem>
                  <MenuItem
                    value="delete-with-music"
                    destructive
                    compact
                    onSelect={() => onDeleteWithMusic(section)}
                  >
                    Delete with Music
                  </MenuItem>
                </>
              ) : (
                <DeleteBarsItem bar={payload.clickedBar} />
              )}
            </>
          );
        }}
      </MenuContent>
    </Menu>
  );
}
