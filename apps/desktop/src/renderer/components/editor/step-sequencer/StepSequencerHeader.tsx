"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import { EditorChoices, EditorSlider } from "@/components/ui/editor-chrome";
import { STARTER_BEATS, type StarterBeat } from "@/lib/editor/starter-beats";

/** Lengths of a beat to pick from, in bars. */
const BAR_CHOICES = [1, 2, 4];
const NO_ROOM = "The next clip is in the way";

export function StepSequencerHeader({
  viewTabs,
  clipName,
  status,
  isEditable,
  bars,
  fitsBars,
  swing,
  onCollapse,
  onStarterBeat,
  onClear,
  onBarsChange,
  onSwingChange,
  onSwingCommit,
}: {
  viewTabs: ReactNode;
  clipName: string | null;
  status: string;
  isEditable: boolean;
  /** Length of the beat. A clip can be cut to any length, so this isn't always whole. */
  bars: number;
  /** Whether the track has room for a beat of this length. */
  fitsBars: (bars: number) => boolean;
  swing: number;
  onCollapse: () => void;
  onStarterBeat: (beat: StarterBeat) => void;
  onClear: () => void;
  onBarsChange: (bars: number) => void;
  onSwingChange: (swing: number) => void;
  onSwingCommit: (swing: number) => void;
}) {
  const choices = BAR_CHOICES.includes(bars)
    ? BAR_CHOICES
    : [...BAR_CHOICES, bars].sort((a, b) => a - b);
  const swingPercent = Math.round(swing * 100);

  return (
    <div className="editor-piano-roll-header min-h-10.25">
      <div className="flex min-w-0 items-center gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6 shrink-0"
                onClick={onCollapse}
                aria-label="Collapse step sequencer"
              />
            }
          >
            <ChevronDown size={14} />
          </TooltipTrigger>
          <TooltipContent side="bottom">Collapse step sequencer</TooltipContent>
        </Tooltip>
        {viewTabs}
        <span
          className="truncate text-xs font-medium @max-[52rem]/piano-roll:hidden"
          title={clipName ?? undefined}
        >
          {clipName ?? "No drum clip selected"}
        </span>
        <span className="editor-detail-meta truncate @max-[76rem]/piano-roll:hidden" role="status">
          {status}
        </span>
      </div>
      {isEditable && (
        <div className="flex shrink-0 items-center gap-3">
          <Menu>
            <MenuTrigger variant="quiet" size="caption">
              <span className="@max-[46rem]/piano-roll:sr-only">Start from a beat</span>
              <span className="hidden @max-[46rem]/piano-roll:inline" aria-hidden>
                Beats
              </span>
              <ChevronDown size={12} className="opacity-60" aria-hidden />
            </MenuTrigger>
            <MenuContent align="end" aria-label="Start from a beat">
              {STARTER_BEATS.map((beat) => (
                <MenuItem
                  key={beat.name}
                  value={beat.name}
                  compact
                  disabled={!fitsBars(beat.bars)}
                  title={fitsBars(beat.bars) ? undefined : NO_ROOM}
                  onSelect={() => onStarterBeat(beat)}
                >
                  {beat.name}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem value="empty" compact onSelect={onClear}>
                Empty
              </MenuItem>
            </MenuContent>
          </Menu>
          <div className="editor-step-setting">
            <span className="@max-[46rem]/piano-roll:hidden" aria-hidden>
              Bars
            </span>
            <EditorChoices
              editor="detail-tab"
              label="Length of the beat in bars"
              choices={choices.map((choice) => ({
                value: String(choice),
                label: String(Math.round(choice * 100) / 100),
                disabledReason: fitsBars(choice) ? undefined : NO_ROOM,
              }))}
              value={String(bars)}
              onValueChange={(next) => onBarsChange(Number(next))}
            />
          </div>
          <div className="editor-step-setting">
            <span className="@max-[46rem]/piano-roll:hidden" aria-hidden>
              Swing
            </span>
            <EditorSlider
              editor="velocity"
              min={0}
              max={100}
              step={1}
              value={swingPercent}
              onValueChange={(next) => onSwingChange(next / 100)}
              onValueCommit={(next) => onSwingCommit(next / 100)}
              aria-label="Swing"
              aria-valuetext={`${swingPercent}%`}
            />
            <span className="w-8 text-right font-mono tabular-nums @max-[46rem]/piano-roll:hidden">{swingPercent}%</span>
          </div>
        </div>
      )}
    </div>
  );
}
