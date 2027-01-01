"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import type { MidiTrack, Project, StoreAction } from "@composer/song";
import type { DrumKitId } from "@composer/song/instruments";
import { usePlayedPitches } from "@/hooks/useDrumPads";
import { usePressedPitches } from "@/hooks/usePressedPitches";
import { takeLettersBack, type SoftwareKeyboardState } from "@/hooks/useSoftwareKeyboard";
import type { DrumPad } from "@/lib/editor/drum-pads";
import { findTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { cn } from "@composer/ui/lib/utils";
import { DrumKitSelect } from "./DrumKitSelect";

/** A drum kit to play with the mouse or the letters on its pads. */
export function DrumPads({
  project,
  track,
  kit,
  pads,
  keyboard,
  isBesideSteps,
  dispatch,
}: {
  project: Project;
  track: MidiTrack;
  kit: DrumKitId;
  pads: readonly DrumPad[];
  keyboard: Pick<SoftwareKeyboardState, "hitPad" | "release">;
  /** Next to the step sequencer, and not in a panel of its own. */
  isBesideSteps: boolean;
  dispatch: (action: StoreAction) => void;
}) {
  const pressed = usePressedPitches();
  const played = usePlayedPitches(track);
  const isLit = (pitch: number) => pressed.has(pitch) || played.has(pitch);

  const { hitPad, release } = keyboard;
  /** The pitch under each pointer that is down. */
  const heldRef = useRef(new Map<number, number>());
  const letGo = (event: PointerEvent) => {
    const pitch = heldRef.current.get(event.pointerId);
    if (pitch === undefined) return;
    heldRef.current.delete(event.pointerId);
    release(pitch, event.timeStamp);
  };
  useEffect(() => {
    const held = heldRef.current;
    // Pads that close while one is pressed never see the pointer come up.
    return () => {
      for (const pitch of held.values()) release(pitch, performance.now());
      held.clear();
    };
  }, [release]);

  return (
    <div
      role="group"
      className={cn("editor-drum-pads", isBesideSteps && "is-beside-steps")}
      aria-label="Drum pads"
      style={{ "--track-accent": findTrackHeaderAccentColor(track.id, project.tracks) }}
      // Focus stays off the pads, so Space still plays the song.
      onMouseDown={(event) => {
        if (!(event.target as Element).closest(".editor-drum-pads-grid")) return;
        event.preventDefault();
        takeLettersBack();
      }}
    >
      <div className="editor-drum-pads-controls">
        {!isBesideSteps && (
          <span className="editor-software-keyboard-track" title={track.name}>
            {track.name}
          </span>
        )}
        <DrumKitSelect track={track} kit={kit} dispatch={dispatch} />
        <p className="editor-drum-pads-hint">
          Click or type the letters. Hold Shift to play softer.
        </p>
      </div>
      <div className="editor-drum-pads-grid">
        {pads.map(({ letter, sound }) => (
          // eslint-disable-next-line no-restricted-syntax -- a drum pad, played on press
          <button
            key={letter}
            type="button"
            tabIndex={-1}
            disabled={!sound}
            aria-label={sound ? undefined : `Empty pad ${letter}`}
            className={cn(
              "editor-drum-pad",
              sound?.pitches.some(isLit) && "is-lit",
            )}
            onPointerDown={(event) => {
              if (event.button !== 0 || !sound) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              heldRef.current.set(event.pointerId, sound.pitch);
              hitPad({ pitch: sound.pitch, atMs: event.timeStamp, isSoft: event.shiftKey });
            }}
            onPointerUp={letGo}
            onPointerCancel={letGo}
          >
            <span className="editor-drum-pad-name">{sound?.name}</span>{" "}
            <kbd className="editor-drum-pad-letter">{letter}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}
