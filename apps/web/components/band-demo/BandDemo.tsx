"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { cn } from "@composer/ui/lib/utils";
import { Wave } from "@/components/songs/Waveform";
import { waveShape } from "@/components/songs/wave-shape";
import { BandLoop, LOOP_SECONDS } from "./band-loop";
import { LOUDNESS } from "./loudness";

const TRACKS = [
  { name: "Guitar", color: "bg-(--track-0)", shape: waveShape(LOUDNESS.guitar), isBand: false },
  { name: "Drums", color: "bg-(--track-1)", shape: waveShape(LOUDNESS.drums), isBand: true },
  { name: "Bass", color: "bg-(--track-2)", shape: waveShape(LOUDNESS.bass), isBand: true },
];

const LINK = "underline underline-offset-4 hover:text-foreground";

/** A real guitar recording, and the drums and bass a music model wrote to it, which join without a gap. */
export function BandDemo() {
  const [loop] = useState(() => new BandLoop());
  const [hasBand, setHasBand] = useState(false);
  const [state, setState] = useState<"paused" | "loading" | "playing" | "failed">("paused");
  const playheadRef = useRef<HTMLDivElement>(null);
  const isOn = state === "playing" || state === "loading";

  useEffect(() => {
    function pause() {
      loop.pause();
      setState("paused");
    }
    // A song further up the page takes over. Its event doesn't bubble, so it is caught on its way down.
    function pauseForSong(event: Event) {
      if (event.target instanceof HTMLAudioElement) pause();
    }
    document.addEventListener("play", pauseForSong, { capture: true });
    return () => {
      document.removeEventListener("play", pauseForSong, { capture: true });
      // Next keeps a page that someone leaves, hidden, and its sound would go on.
      pause();
    };
  }, [loop]);

  useEffect(() => {
    if (state !== "playing") return;
    let frame = requestAnimationFrame(function follow() {
      if (playheadRef.current) {
        playheadRef.current.style.insetInlineStart = `${(loop.position / LOOP_SECONDS) * 100}%`;
      }
      frame = requestAnimationFrame(follow);
    });
    return () => cancelAnimationFrame(frame);
  }, [loop, state]);

  async function togglePlaying() {
    if (isOn) {
      loop.pause();
      setState("paused");
      return;
    }
    for (const audio of document.querySelectorAll("audio")) audio.pause();
    setState("loading");
    try {
      if (await loop.play()) setState("playing");
    } catch {
      loop.pause();
      setState("failed");
    }
  }

  return (
    <section aria-labelledby="band-demo-title" className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 id="band-demo-title" className="section-title text-balance">
          Play the guitar. Get the band.
        </h2>
        <p className="max-w-[72ch] text-[0.9375rem] leading-6 text-pretty text-muted-foreground">
          Drop in one recording and ask for the rest. New parts follow its timing and its chords.
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-8 rounded-3xl bg-card p-4 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:p-12">
        <div className="flex flex-col items-start gap-6">
          <p className="rounded-2xl bg-secondary px-4 py-3 leading-6">Add soft drums and a warm bass.</p>
          <RadioChips
            aria-label="What you hear"
            className="w-full gap-2"
            value={hasBand ? "after" : "before"}
            onValueChange={(next) => {
              setHasBand(next === "after");
              loop.setHasBand(next === "after");
            }}
          >
            <Choice value="before" title="Before" text="Just the guitar" />
            <Choice value="after" title="After" text="The whole band" />
          </RadioChips>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button size="xl" className="min-w-26" onClick={togglePlaying}>
              <svg aria-hidden viewBox="0 0 16 16" fill="currentColor">
                <path d={isOn ? "M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" : "M4 2.5v11l9.5-5.5z"} />
              </svg>
              {isOn ? "Pause" : "Play"}
            </Button>
            <p role="status" className="text-sm text-muted-foreground">
              {state === "failed" && "Unable to load the music. Check your connection and try again."}
            </p>
          </div>
        </div>
        <div aria-hidden className="overflow-clip rounded-xl border border-border bg-background">
          <div className="flex h-9 items-center ps-20 text-xs text-muted-foreground tabular-nums">
            {Array.from({ length: 8 }, (_, bar) => (
              <span key={bar} className="flex-1 ps-1">
                {bar + 1}
              </span>
            ))}
          </div>
          <div className="relative">
            {TRACKS.map(({ name, color, shape, isBand }) => (
              <div key={name} className="flex h-16 border-t border-border sm:h-20">
                <div className="flex w-20 shrink-0 items-center gap-2.5 text-sm font-medium">
                  <span className={cn("h-full w-1", color)} />
                  {name}
                </div>
                <div
                  className={cn(
                    "relative my-1 flex-1 overflow-clip rounded-md text-(--color-text-on-bright) transition-opacity duration-200",
                    color,
                    isBand && !hasBand && "opacity-20",
                  )}
                >
                  <Wave shape={shape} />
                </div>
              </div>
            ))}
            <div className="absolute inset-y-0 start-20 end-0">
              <div ref={playheadRef} className="absolute inset-y-0 start-0 w-0.5 bg-(--playhead)" />
            </div>
          </div>
        </div>
      </div>
      <p className="max-w-[96ch] text-sm text-pretty text-muted-foreground">
        The guitar is part of a recording from{" "}
        <a href="https://doi.org/10.5281/zenodo.3371780" className={LINK}>
          GuitarSet
        </a>{" "}
        (
        <a href="https://creativecommons.org/licenses/by/4.0/" className={LINK}>
          CC BY 4.0
        </a>
        ). Mureka V8 wrote the drums and bass. In Composer, it works with your own key.
      </p>
    </section>
  );
}

function Choice({ value, title, text }: { value: string; title: string; text: string }) {
  return (
    <RadioChip
      value={value}
      className="h-auto flex-[1_1_9rem] cursor-pointer flex-col items-start rounded-xl bg-transparent px-4 py-3 text-start text-sm font-normal data-checked:border-transparent data-checked:bg-secondary data-checked:text-foreground"
    >
      <span className="text-muted-foreground">{title}</span>
      <span className="text-base font-medium">{text}</span>
    </RadioChip>
  );
}
