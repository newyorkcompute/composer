"use client";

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
              sound && (pressed.has(sound.pitch) || played.has(sound.pitch)) && "is-lit",
            )}
            onPointerDown={(event) => {
              if (event.button !== 0 || !sound) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              keyboard.hitPad(sound.pitch, event.timeStamp, event.shiftKey);
            }}
            onPointerUp={(event) => sound && keyboard.release(sound.pitch, event.timeStamp)}
            onPointerCancel={(event) => sound && keyboard.release(sound.pitch, event.timeStamp)}
          >
            <span className="editor-drum-pad-name">{sound?.name}</span>{" "}
            <kbd className="editor-drum-pad-letter">{letter}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}
