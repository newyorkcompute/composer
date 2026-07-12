"use client";

import { barToPx as barToPxZoom } from "@/lib/editor/zoom";
import { useArrangementZoom } from "@/hooks/useArrangementZoom";
import { useProjectStore } from "@/hooks/useProjectStore";

export function SectionLane() {
  const { project, dispatch } = useProjectStore();
  const { pixelsPerBeat } = useArrangementZoom();
  const { beatsPerBar } = project.timeSignature;
  const totalWidth = barToPxZoom(project.lengthBars, beatsPerBar, pixelsPerBeat);

  return (
    <div
      className="editor-section-lane"
      style={{ width: totalWidth }}
      aria-label="Song sections"
    >
      {project.sections.map((section) => {
        const left = barToPxZoom(section.startBar, beatsPerBar, pixelsPerBeat);
        const width = barToPxZoom(section.endBar - section.startBar, beatsPerBar, pixelsPerBeat);
        const isSelected =
          project.selection.barRange?.startBar === section.startBar &&
          project.selection.barRange?.endBar === section.endBar;

        return (
          <button
            key={section.id}
            type="button"
            className={`editor-section-chip ${isSelected ? "is-selected" : ""}`}
            style={{
              left,
              width,
              backgroundColor: section.color ?? "var(--gray-500)",
            }}
            onClick={() =>
              dispatch({
                type: "SET_SELECTION",
                selection: {
                  ...project.selection,
                  barRange: { startBar: section.startBar, endBar: section.endBar },
                },
              })
            }
            aria-pressed={isSelected}
          >
            {section.name}
          </button>
        );
      })}
    </div>
  );
}
