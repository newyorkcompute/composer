"use client";

import { ChevronRight } from "lucide-react";
import {
  MenuItem,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@composer/ui/components/menu";
import { deleteBarsPieces, insertBarsPieces } from "@composer/song/arrange-bars";
import { formatBarsLabel } from "@composer/song/format-bars";
import type { Bar, BarRange, Project } from "@composer/song";
import { useArrangeBars } from "@/hooks/useArrangeBars";
import { useProjectStore } from "@/hooks/useProjectStore";

const BAR_COUNTS = [1, 2, 4, 8];

/** The selected bars, if the click was on them. */
function clickedBars({ selection, lengthBars }: Project, bar: Bar): BarRange {
  const selected = selection.barRange;
  return selected && bar >= selected.startBar && bar < selected.endBar
    ? { ...selected, endBar: Math.min(selected.endBar, lengthBars) }
    : { startBar: bar, endBar: bar + 1 };
}

export function InsertBarsMenu({ atBar }: { atBar: Bar }) {
  const { project } = useProjectStore();
  const arrangeBars = useArrangeBars();
  return (
    <MenuSub>
      <MenuSubTrigger>
        <span>Insert empty bars at bar {atBar + 1}</span>
        <ChevronRight className="ml-auto size-3" aria-hidden />
      </MenuSubTrigger>
      <MenuSubContent className="min-w-28" aria-label="How many bars to insert">
        {BAR_COUNTS.map((bars) => (
          <MenuItem
            key={bars}
            value={`insert:${bars}`}
            compact
            onSelect={() => arrangeBars(insertBarsPieces(project, { atBar, bars }))}
          >
            {bars === 1 ? "1 bar" : `${bars} bars`}
          </MenuItem>
        ))}
      </MenuSubContent>
    </MenuSub>
  );
}

export function DeleteBarsItem({ bar }: { bar: Bar }) {
  const { project } = useProjectStore();
  const arrangeBars = useArrangeBars();
  if (bar >= project.lengthBars) return null;
  const range = clickedBars(project, bar);
  return (
    <MenuItem
      value="delete-bars"
      destructive
      compact
      onSelect={() => arrangeBars(deleteBarsPieces(project, range))}
    >
      Delete {formatBarsLabel(range)} on all tracks
    </MenuItem>
  );
}
