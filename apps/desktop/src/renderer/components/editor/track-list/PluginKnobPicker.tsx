"use client";

import { ChevronLeft } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import type { PluginKnob } from "@composer/song/track-inserts";
import { EditorButton } from "@/components/ui/editor-chrome";
import type { KnobsOrProblem } from "@/hooks/useKnobChoice";
import { AutomationPopoverTitle } from "@/components/ui/editor-overlays";

/** Synths can have thousands. */
const MOST_SHOWN = 100;

interface KnobListProps {
  read: KnobsOrProblem;
  /** The plugin's numbers for those that were turned last, the latest first. */
  turned: readonly number[];
  search: string;
  onChoose: (knob: PluginKnob) => void;
}

function KnobList({ read, turned, search, onChoose }: KnobListProps) {
  if ("problem" in read) {
    return (
      <p role="alert" className="editor-track-automation-note">
        {read.problem}
      </p>
    );
  }
  const words = search.toLowerCase().split(/\s+/);
  const found = read.knobs.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
  const byId = new Map(found.map((knob) => [knob.id, knob]));
  const latest = turned.flatMap((id) => byId.get(id) ?? []);
  const turnedIds = new Set(turned);
  const others = found.filter(({ id }) => !turnedIds.has(id));
  const parts = [
    { label: "Turned last", knobs: latest },
    { label: latest.length > 0 ? "Others" : "All", knobs: others.slice(0, MOST_SHOWN) },
  ].filter(({ knobs }) => knobs.length > 0);
  return (
    <>
      {parts.map(({ label, knobs }) => (
        <div key={label} role="group" aria-label={label} className="editor-track-automation-group">
          <h3 className="editor-track-automation-group-label">{label}</h3>
          {knobs.map((knob) => (
            <EditorButton key={knob.id} editor="automation-row" onClick={() => onChoose(knob)}>
              {knob.name}
            </EditorButton>
          ))}
        </div>
      ))}
      <p role="status" className="editor-track-automation-note">
        {found.length === 0
          ? "No knob has that name."
          : others.length > MOST_SHOWN
            ? `${others.length - MOST_SHOWN} more. Search to find them.`
            : null}
      </p>
    </>
  );
}

/** Has someone choose one of a plugin's knobs, of which there are too many for a menu. */
export function PluginKnobPicker({
  pluginName,
  read,
  onBack,
  ...list
}: Omit<KnobListProps, "search" | "read"> & {
  pluginName: string;
  /** Null until they are there. */
  read: KnobsOrProblem | null;
  onBack: () => void;
}) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  return (
    <>
      <header className="editor-knob-picker-heading">
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Back" onClick={onBack}>
          <ChevronLeft size={14} aria-hidden />
        </Button>
        <AutomationPopoverTitle>{pluginName} knobs</AutomationPopoverTitle>
      </header>
      <div className="editor-knob-picker-search">
        <Input
          autoFocus
          textSize="sm"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search knobs"
          aria-label={`Search the knobs of ${pluginName}`}
          spellCheck={false}
        />
      </div>
      <div className="editor-track-automation-body editor-scrollbar">
        {read ? (
          <KnobList {...list} read={read} search={deferredSearch} />
        ) : (
          <p role="status" className="editor-track-automation-note">
            Reading the knobs of {pluginName}…
          </p>
        )}
      </div>
    </>
  );
}
