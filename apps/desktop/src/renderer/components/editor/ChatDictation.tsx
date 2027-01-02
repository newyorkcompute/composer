"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Check, LoaderCircle, Mic, X } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import type { Dictation } from "@/hooks/useDictation";
import { inputLevel } from "@/lib/audio/input-level";

const BARS = 40;
const BAR_WIDTH = 2;
const HEIGHT = 20;
const STEP_MS = 60;
/** Quieter than this draws a dot. Speech peaks around -20 to -6 dB. */
const FLOOR_DB = -48;

function barHeight(peak: number): number {
  const level = peak > 0 ? 1 - Math.max(FLOOR_DB, 20 * Math.log10(peak)) / FLOOR_DB : 0;
  return Math.max(BAR_WIDTH, Math.min(1, level) * HEIGHT);
}

/** How loud the voice was over the last few seconds, newest on the right. */
export function VoiceWave() {
  const barsRef = useRef<SVGGElement>(null);
  useEffect(() => {
    const heights = Array.from({ length: BARS }, () => BAR_WIDTH);
    // Whatever was left from the last time the microphone was open.
    inputLevel.take();
    const timer = setInterval(() => {
      const [left, right] = inputLevel.take();
      heights.shift();
      heights.push(barHeight(Math.max(left.peak, right.peak)));
      for (const [index, bar] of [...(barsRef.current?.children ?? [])].entries()) {
        bar.setAttribute("height", String(heights[index]));
        bar.setAttribute("y", String((HEIGHT - heights[index]!) / 2));
      }
    }, STEP_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <svg className="min-w-0 flex-1 self-center text-foreground" height={HEIGHT} aria-hidden>
      <g ref={barsRef} fill="currentColor">
        {Array.from({ length: BARS }, (_, index) => (
          <rect
            key={index}
            x={`${(index / BARS) * 100}%`}
            y={(HEIGHT - BAR_WIDTH) / 2}
            width={BAR_WIDTH}
            height={BAR_WIDTH}
            rx={BAR_WIDTH / 2}
          />
        ))}
      </g>
    </svg>
  );
}

export function SpokenTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      250,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="self-center font-mono text-xs text-muted-foreground tabular-nums" aria-hidden>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

export function DictateButton({
  dictation: { status, start },
  disabled,
}: {
  dictation: Dictation;
  disabled: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="quiet"
            size="icon-sm"
            aria-label="Dictate"
            // Disabled buttons can't show their tooltip to keyboard users.
            focusableWhenDisabled
            disabled={disabled || status === "starting"}
            onClick={start}
          />
        }
      >
        <Mic />
      </TooltipTrigger>
      <TooltipContent>Dictate</TooltipContent>
    </Tooltip>
  );
}

/** Takes the place of the buttons under the message while the user speaks. */
export function DictationBar({
  dictation: { status, finish, cancel },
  sendLabel,
  children,
}: {
  dictation: Dictation;
  sendLabel: string;
  /** Buttons that stay within reach while dictating. */
  children?: ReactNode;
}) {
  const isListening = status === "listening";
  const isSending = status === "sending";
  const cancelOnEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") cancel();
  };
  return (
    <div className="editor-composer-bar">
      <Button
        type="button"
        variant="quiet"
        size="icon-sm"
        aria-label="Cancel dictation"
        onClick={cancel}
      >
        <X />
      </Button>
      <span
        role="status"
        className={isListening ? "sr-only" : "flex-1 self-center text-xs text-muted-foreground"}
      >
        {isListening ? "Listening" : "Turning speech into text…"}
      </span>
      {isListening && (
        <>
          <VoiceWave />
          <SpokenTime />
        </>
      )}
      {children}
      {!isSending && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="quiet"
                size="icon-sm"
                aria-label="Edit before sending"
                focusableWhenDisabled
                disabled={!isListening}
                onClick={finish}
                onKeyDown={cancelOnEscape}
              />
            }
          >
            {isListening ? <Check /> : <LoaderCircle className="animate-spin" />}
          </TooltipTrigger>
          <TooltipContent>Edit before sending</TooltipContent>
        </Tooltip>
      )}
      <Button
        type="submit"
        size="icon-sm"
        aria-label={sendLabel}
        // The button that was pressed to get here is gone, and so would the focus be.
        autoFocus
        focusableWhenDisabled
        disabled={isSending}
        onKeyDown={cancelOnEscape}
      >
        {isSending ? <LoaderCircle className="animate-spin" /> : <ArrowUp size={14} />}
      </Button>
    </div>
  );
}
