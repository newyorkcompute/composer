"use client";

import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import type { MidiDetailView } from "./midi-detail-view";

export type MidiDetailViewTabsProps = {
  value: MidiDetailView;
  onValueChange: (view: MidiDetailView) => void;
};

export function MidiDetailViewTabs({
  value,
  onValueChange,
}: MidiDetailViewTabsProps) {
  return (
    <div className="editor-midi-detail-tabs">
      <Tabs
        value={value}
        onValueChange={(next) => {
          if (next === "piano-roll" || next === "score") {
            onValueChange(next);
          }
        }}
      >
        <TabsList aria-label="MIDI detail view">
          <TabsTab value="piano-roll" selected={value === "piano-roll"}>
            Piano roll
          </TabsTab>
          <TabsTab value="score" selected={value === "score"}>
            Score
          </TabsTab>
        </TabsList>
      </Tabs>
    </div>
  );
}
