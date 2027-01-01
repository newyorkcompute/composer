"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, LoaderCircle, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { cn } from "@composer/ui/lib/utils";
import { countedBeatLength } from "@composer/song/time-signature";
import type { ClipAttachment, HumBeat } from "@/hooks/useClipAttachment";
import { SpokenTime, VoiceWave } from "./ChatDictation";

const LOOK_MS = 20;

/** Lights up with each beat, without a sound that the microphone would pick up. */
function BeatLights({ beat: { startMs, tempo, timeSignature } }: { beat: HumBeat }) {
  const { beatsPerBar } = timeSignature;
  const msPerBeat = (countedBeatLength(timeSignature) * 60_000) / tempo;
  const [lit, setLit] = useState(-1);
  useEffect(() => {
    const look = () => {
      const beats = Math.floor((performance.now() - startMs) / msPerBeat);
      // One bar is counted in. Before that, nothing is heard yet.
      setLit(beats < -beatsPerBar ? -1 : (beats + beatsPerBar) % beatsPerBar);
    };
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [beatsPerBar, msPerBeat, startMs]);

  return (
    <span className="flex shrink-0 items-center gap-1 self-center" aria-hidden>
      {Array.from({ length: beatsPerBar }, (_, index) => (
        <span
          key={index}
          className={cn(
            "size-2 rounded-full bg-muted-foreground/30",
            index === lit && (index === 0 ? "bg-primary" : "bg-foreground"),
          )}
        />
      ))}
    </span>
  );
}

const STATUS_TEXT = {
  idle: "",
  starting: "Opening the microphone…",
  counting: "Get ready…",
  recording: "Recording",
  saving: "Adding it to the song…",
} satisfies Record<ClipAttachment["status"], string>;

/** Takes the place of the buttons under the message while the user hums or sings. */
export function ChatHumBar({
  attachment: { status, beat, finish, cancel },
  children,
}: {
  attachment: ClipAttachment;
  /** Buttons that stay within reach. */
  children?: ReactNode;
}) {
  const isRecording = status === "recording";
  return (
    <div className="editor-composer-bar">
      <Button type="button" variant="quiet" size="icon-sm" aria-label="Cancel" onClick={cancel}>
        <X />
      </Button>
      {beat && status !== "saving" && <BeatLights beat={beat} />}
      <span
        role="status"
        className={isRecording ? "sr-only" : "flex-1 self-center text-xs text-muted-foreground"}
      >
        {STATUS_TEXT[status]}
      </span>
      {isRecording && (
        <>
          <VoiceWave />
          <SpokenTime />
        </>
      )}
      {children}
      <Button
        type="button"
        size="icon-sm"
        aria-label="Finish recording"
        // The menu that was used to get here is gone, and so would the focus be.
        autoFocus
        focusableWhenDisabled
        disabled={!isRecording}
        onClick={finish}
        onKeyDown={(event) => {
          if (event.key === "Escape") cancel();
        }}
      >
        {status === "starting" || status === "saving" ? (
          <LoaderCircle className="animate-spin" />
        ) : (
          <Check />
        )}
      </Button>
    </div>
  );
}
