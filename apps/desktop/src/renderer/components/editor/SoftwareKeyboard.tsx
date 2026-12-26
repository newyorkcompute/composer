"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import {
  MAX_PITCH,
  takeLettersBack,
  type SoftwareKeyboardState,
} from "@/hooks/useSoftwareKeyboard";
import { useProjectContent } from "@/hooks/useProjectStore";
import { cNoteLabel, isBlackKey, midiPitchLabel } from "@/lib/editor/piano-roll";
import { resolvePianoRollAuditionTrackId } from "@/lib/editor/piano-roll-audition";
import { findTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { midiKeyboards } from "@/lib/midi/midi-keyboards";
import { letterForSemitone } from "@/lib/midi/typing-keys";
import { cn } from "@composer/ui/lib/utils";

/** Three octaves and the C above them. */
const KEY_COUNT = 37;

/** Keys down on any keyboard, so playing a MIDI keyboard lights them up too. */
function usePressedPitches(): ReadonlySet<number> {
  const [pressed, setPressed] = useState<ReadonlySet<number>>(new Set());
  useEffect(
    () =>
      midiKeyboards.subscribe(({ type, pitch }) =>
        setPressed((current) => {
          const next = new Set(current);
          if (type === "down") next.add(pitch);
          else next.delete(pitch);
          return next;
        }),
      ),
    [],
  );
  return pressed;
}

function Stepper({
  label,
  keys,
  value,
  onStep,
}: {
  label: string;
  keys: readonly [string, string];
  value: string;
  onStep: (steps: 1 | -1) => void;
}) {
  return (
    <div className="editor-software-keyboard-stepper">
      <span>{label}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`${label} down`}
        title={`${label} down (${keys[0]})`}
        onClick={() => onStep(-1)}
      >
        <Minus />
      </Button>
      <output aria-label={label}>{value}</output>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`${label} up`}
        title={`${label} up (${keys[1]})`}
        onClick={() => onStep(1)}
      >
        <Plus />
      </Button>
    </div>
  );
}

function PianoKeys({ keyboard }: { keyboard: SoftwareKeyboardState }) {
  const { basePitch, press, release } = keyboard;
  const pressed = usePressedPitches();
  /** Only a drag that began on a key plays the keys it passes over, not a dragged clip. */
  const isPlayingRef = useRef(false);
  useEffect(() => {
    const stop = () => {
      isPlayingRef.current = false;
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);
  const pitches = Array.from({ length: KEY_COUNT }, (_, index) => basePitch + index).filter(
    (pitch) => pitch <= MAX_PITCH,
  );
  const whiteKeyPercent = 100 / pitches.filter((pitch) => !isBlackKey(pitch)).length;

  return (
    <div className="editor-software-keyboard-keys">
      {pitches.map((pitch, index) => {
        const isBlack = isBlackKey(pitch);
        const whiteKeysBefore = pitches.slice(0, index).filter((p) => !isBlackKey(p)).length;
        return (
          // eslint-disable-next-line no-restricted-syntax -- a piano key, played by press and hold
          <button
            key={pitch}
            type="button"
            tabIndex={-1}
            aria-label={midiPitchLabel(pitch)}
            className={cn(
              "editor-software-key",
              isBlack ? "is-black" : "is-white",
              pressed.has(pitch) && "is-pressed",
            )}
            style={{
              "--key-left": `${whiteKeysBefore * whiteKeyPercent}%`,
              "--key-width": `${whiteKeyPercent * 0.62}%`,
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              // Touch captures the pointer, which would stop slides reaching other keys.
              event.currentTarget.releasePointerCapture?.(event.pointerId);
              isPlayingRef.current = true;
              press(pitch, event.timeStamp);
            }}
            onPointerEnter={(event) => {
              if (isPlayingRef.current) press(pitch, event.timeStamp);
            }}
            onPointerUp={(event) => release(pitch, event.timeStamp)}
            onPointerLeave={(event) => {
              if (isPlayingRef.current) release(pitch, event.timeStamp);
            }}
            onPointerCancel={(event) => release(pitch, event.timeStamp)}
          >
            {letterForSemitone(index) ?? cNoteLabel(pitch)}
          </button>
        );
      })}
    </div>
  );
}

/** A piano under the arrangement, played with the mouse or the letters on its keys. */
export function SoftwareKeyboard({
  keyboard,
  onAddMidiTrack,
}: {
  keyboard: SoftwareKeyboardState;
  onAddMidiTrack: () => void;
}) {
  const { project } = useProjectContent();
  const trackId = resolvePianoRollAuditionTrackId(project, null);
  const track = project.tracks.find((candidate) => candidate.id === trackId);

  return (
    <div
      role="toolbar"
      className="editor-software-keyboard"
      aria-label="On-screen keyboard"
      style={{ "--track-accent": findTrackHeaderAccentColor(track?.id, project.tracks) }}
      // Focus stays off the panel, so Space still plays the song.
      onMouseDown={(event) => {
        event.preventDefault();
        takeLettersBack();
      }}
    >
      <div className="editor-software-keyboard-controls">
        {track ? (
          <span className="editor-software-keyboard-track" title={track.name}>
            {track.name}
          </span>
        ) : (
          <Button type="button" size="sm" variant="secondary" onClick={onAddMidiTrack}>
            Add a MIDI track to play
          </Button>
        )}
        <Stepper
          label="Octave"
          keys={["Z", "X"]}
          value={midiPitchLabel(keyboard.basePitch)}
          onStep={keyboard.shiftOctave}
        />
        <Stepper
          label="Velocity"
          keys={["C", "V"]}
          value={String(keyboard.velocity)}
          onStep={keyboard.shiftVelocity}
        />
      </div>
      <PianoKeys keyboard={keyboard} />
    </div>
  );
}
