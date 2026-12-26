"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { clipPath } from "./clip-drawing";
import { DemoPlayer } from "./player";
import { BARS, EDITS, songWith, type Clip, type EditId, type TrackId } from "./song";

const TRACKS: { id: TrackId; name: string }[] = [
  { id: "guitar", name: "Guitar" },
  { id: "bass", name: "Bass" },
  { id: "drums", name: "Drums" },
  { id: "chords", name: "Chords" },
];

/** A small Composer to play with. It is scripted, and its sound is made in the browser. */
export function EditDemo() {
  const [edits, setEdits] = useState<EditId[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const playerRef = useRef<DemoPlayer>(null);
  const editsRef = useRef(edits);
  const playheadRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => playerRef.current?.close(), []);

  const lastEdit = EDITS.find((edit) => edit.id === edits.at(-1));
  const song = songWith(edits);

  function changeEdits(next: EditId[]) {
    editsRef.current = next;
    setEdits(next);
  }

  function togglePlaying() {
    const player = (playerRef.current ??= new DemoPlayer());
    if (isPlaying) {
      player.stop();
    } else {
      player.play(
        () => songWith(editsRef.current),
        (fraction) => playheadRef.current?.style.setProperty("left", `${fraction * 100}%`),
      );
    }
    setIsPlaying(!isPlaying);
  }

  return (
    <section aria-label="Try an edit" className="edit-demo">
      <div className="edit-demo-song">
        <div className="flex items-center gap-3 border-b border-(--color-border) px-3 py-2.5">
          <Button
            size="xl"
            className="w-12 px-0"
            aria-label={isPlaying ? "Stop" : "Play"}
            onClick={togglePlaying}
          >
            <svg aria-hidden viewBox="0 0 16 16" fill="currentColor">
              <path d={isPlaying ? "M3 3h10v10H3z" : "M4 2.5v11l9.5-5.5z"} />
            </svg>
          </Button>
          <span className="font-mono text-sm text-muted-foreground">120 BPM · 4/4 · Am</span>
        </div>
        <div className="edit-demo-row" aria-hidden>
          <span className="edit-demo-name" />
          <div className="edit-demo-ruler">
            {Array.from({ length: BARS }, (_, bar) => (
              <span key={bar}>{bar + 1}</span>
            ))}
          </div>
        </div>
        <div className="relative">
          {TRACKS.map((track) => (
            <div key={track.id} className="edit-demo-row" data-track={track.id}>
              <span className="edit-demo-name">{track.name}</span>
              <div className="edit-demo-lane">
                {song[track.id].map((clip) => (
                  <DemoClip
                    key={`${clip.fromBar}-${clip.madeBy}`}
                    track={track}
                    clip={clip}
                    isNewest={clip.madeBy !== undefined && clip.madeBy === lastEdit?.id}
                  />
                ))}
              </div>
            </div>
          ))}
          <div aria-hidden className="edit-demo-playhead-area">
            <div ref={playheadRef} className="edit-demo-playhead" />
          </div>
        </div>
      </div>
      <div className="edit-demo-requests">
        <h2 className="text-base font-semibold">Ask for a change</h2>
        <div className="flex flex-col gap-2">
          {EDITS.map((edit) => (
            <Button
              key={edit.id}
              variant={edits.includes(edit.id) ? "secondary" : "outline"}
              size="xl"
              className="h-auto min-h-12 w-full justify-start py-2 text-left whitespace-normal"
              aria-pressed={edits.includes(edit.id)}
              onClick={() => changeEdits([...edits.filter((id) => id !== edit.id), edit.id])}
            >
              {edit.request}
            </Button>
          ))}
        </div>
        <p aria-live="polite" className="min-h-12 text-muted-foreground">
          {lastEdit?.reply ??
            "This is a small scripted demo. Pick a request, see which bars change, then press play."}
        </p>
        {lastEdit && (
          <Button
            variant="link"
            size="xl"
            className="self-start px-0"
            onClick={() => changeEdits(edits.slice(0, -1))}
          >
            Go back to before this
          </Button>
        )}
      </div>
    </section>
  );
}

function DemoClip({
  track,
  clip,
  isNewest,
}: {
  track: (typeof TRACKS)[number];
  clip: Clip;
  isNewest: boolean;
}) {
  const bars = clip.toBar - clip.fromBar;
  return (
    <div
      className="edit-demo-clip"
      data-new={clip.madeBy !== undefined || undefined}
      data-newest={isNewest || undefined}
      style={{ left: `${(clip.fromBar / BARS) * 100}%`, width: `${(bars / BARS) * 100}%` }}
    >
      <svg
        role="img"
        aria-label={`${track.name}, bars ${clip.fromBar + 1} to ${clip.toBar}`}
        viewBox={`${clip.fromBar * 8} 0 ${bars * 8} 100`}
        preserveAspectRatio="none"
      >
        <path d={clipPath(track.id, clip)} />
      </svg>
    </div>
  );
}
