import type { RefObject } from "react";
import { EditorChoices } from "@/components/ui/editor-chrome";
import { useTabFocus } from "@/hooks/useTabFocus";
import type { DrumView } from "@/lib/editor/detail-track";

const DRUM_VIEWS: readonly { value: DrumView; label: string }[] = [
  { value: "steps", label: "Steps" },
  { value: "notes", label: "Notes" },
];

/** Switches the clip of a drum track between the step sequencer and the piano roll. */
export function DrumViewTabs({
  view,
  onViewChange,
  takesFocusRef,
}: {
  view: DrumView;
  onViewChange: (view: DrumView) => void;
  takesFocusRef: RefObject<boolean>;
}) {
  const { groupRef, handOver } = useTabFocus(takesFocusRef);
  return (
    <EditorChoices
      ref={groupRef}
      editor="detail-tab"
      label="Drum editor"
      choices={DRUM_VIEWS}
      value={view}
      onValueChange={(next) => {
        handOver();
        onViewChange(next);
      }}
    />
  );
}
