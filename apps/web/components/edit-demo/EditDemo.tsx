"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { clipPath } from "./clip-drawing";
import { DemoPlayer } from "./player";
import { BARS, EDITS, songWith, type Clip, type EditId, type TrackId } from "./song";

const TRACKS: { id: TrackId; name: string; clip: string; edited: string }[] = [
  { id: "guitar", name: "Guitar", clip: "Porch take", edited: "Porch take" },
  { id: "bass", name: "Bass", clip: "Bass line", edited: "Bass line" },
  { id: "drums", name: "Drums", clip: "Beat", edited: "New break" },
  { id: "chords", name: "Chords", clip: "Chords", edited: "Lift" },
];

const SECTIONS = ["Verse", "Chorus"];

/** A small Composer to play with. It is scripted, and its sound is made in the browser. */
export function EditDemo() {
  // It opens on what the headline above it says: four bars changed, the rest kept.
  const [edits, setEdits] = useState<EditId[]>(["break"]);
  const [isPlaying, setIsPlaying] = useState(false);
  const playerRef = useRef<DemoPlayer>(null);
  const editsRef = useRef(edits);
  const playheadRef = useRef<HTMLDivElement>(null);
  const bassToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => () => playerRef.current?.close(), []);

  const lastEdit = EDITS.find((edit) => edit.id === edits.at(-1));
  const song = songWith(edits);

  function toggleEdit(id: EditId) {
    const next = edits.includes(id) ? edits.filter((edit) => edit !== id) : [...edits, id];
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
        (fraction) => playheadRef.current?.style.setProperty("transform", `translateX(${fraction * 100}%)`),
      );
    }
    setIsPlaying(!isPlaying);
  }

  return (
    <section aria-label="Try an edit" className="edit-demo">
      <div className="edit-demo-bar">
        <Button size="xl" className="ps-4" onClick={togglePlaying}>
          <svg aria-hidden viewBox="0 0 16 16" fill="currentColor">
            <path d={isPlaying ? "M3 3h10v10H3z" : "M4 2.5v11l9.5-5.5z"} />
          </svg>
          {isPlaying ? "Stop" : "Play"}
        </Button>
        <span className="font-semibold">Porch Song</span>
        <span className="ms-auto text-sm text-muted-foreground tabular-nums max-sm:hidden">
          120 BPM · 4/4 · Am
        </span>
      </div>

      <div className="edit-demo-panels">
        <div className="edit-demo-song">
          <div className="edit-demo-row edit-demo-ruler" aria-hidden>
            <span className="edit-demo-name" />
            <div className="relative">
              <div className="edit-demo-sections">
                {SECTIONS.map((section) => (
                  <span key={section}>{section}</span>
                ))}
              </div>
              <div className="edit-demo-bars">
                {Array.from({ length: BARS }, (_, bar) => (
                  <span key={bar}>{bar + 1}</span>
                ))}
              </div>
              {lastEdit && (
                <div className="edit-demo-range" style={placeOf(lastEdit.fromBar, lastEdit.toBar)} />
              )}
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
                  {song[track.id].length === 0 && (
                    <button
                      type="button"
                      className="edit-demo-empty"
                      onClick={() => {
                        toggleEdit("bass");
                        // This button goes away, so the keyboard carries on at the one like it.
                        bassToggleRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      Add a bass line
                    </button>
                  )}
                </div>
              </div>
            ))}
            <div aria-hidden className="edit-demo-playhead-area">
              <div ref={playheadRef} className="edit-demo-playhead" />
            </div>
          </div>
        </div>

        <div className="edit-demo-chat">
          <div aria-live="polite" className="edit-demo-talk">
            {lastEdit ? (
              <Fragment key={lastEdit.id}>
                <p className="edit-demo-request">{lastEdit.request}</p>
                <p>{lastEdit.reply}</p>
              </Fragment>
            ) : (
              <p>This is the song as it was recorded. Ask for a change and see which bars move.</p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm text-muted-foreground">Turn changes on and off</h2>
            {EDITS.map((edit) => {
              const isOn = edits.includes(edit.id);
              return (
                <Button
                  key={edit.id}
                  ref={edit.id === "bass" ? bassToggleRef : undefined}
                  variant={isOn ? "secondary" : "outline"}
                  size="xl"
                  className="h-auto min-h-11 w-full justify-start px-3.5 py-2 text-left text-[0.9375rem] whitespace-normal"
                  aria-pressed={isOn}
                  onClick={() => toggleEdit(edit.id)}
                >
                  <svg
                    aria-hidden
                    viewBox="0 0 16 16"
                    className="fill-none stroke-current stroke-2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={isOn ? "M3 8.5l3.2 3.2L13 5" : "M8 3v10M3 8h10"} />
                  </svg>
                  {edit.request}
                </Button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function placeOf(fromBar: number, toBar: number) {
  return { left: `${(fromBar / BARS) * 100}%`, width: `${((toBar - fromBar) / BARS) * 100}%` };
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
  const isMadeByAi = clip.madeBy !== undefined;
  return (
    <div
      className="edit-demo-clip"
      data-new={isMadeByAi || undefined}
      data-newest={isNewest || undefined}
      style={placeOf(clip.fromBar, clip.toBar)}
    >
      <div className="edit-demo-clip-face">
        <span aria-hidden className="edit-demo-clip-name">
          {isMadeByAi && <b>AI</b>}
          {isMadeByAi ? track.edited : track.clip}
        </span>
        <svg
          role="img"
          aria-label={`${track.name}, bars ${clip.fromBar + 1} to ${clip.toBar}${isMadeByAi ? ", made by AI" : ""}`}
          viewBox={`${clip.fromBar * 8} 0 ${bars * 8} 100`}
          preserveAspectRatio="none"
        >
          <path d={clipPath(track.id, clip)} />
        </svg>
      </div>
    </div>
  );
}
