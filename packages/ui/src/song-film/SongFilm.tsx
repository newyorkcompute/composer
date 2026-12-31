"use client";

import { useEffect, useRef, type Ref } from "react";
import { ArrowUp, Check, Pause, Play } from "lucide-react";

import type {} from "../css-custom-properties";
import { Button } from "../components/button";
import { cn } from "../lib/utils";
import { useFilm } from "./useFilm";
import { FILM_STEPS, playheadAt, STILL, type FilmChat } from "./film";
import { BAR_NUMBERS, GENERATED_TRACKS, RECORDING, type FilmTrack } from "./song";

const DESCRIPTION =
  "A song building itself: a guitar recording drops in, AI adds bass, drums and chords, then only the drums in bars 5 to 8 change.";

/** Heights of the bars that move while the film's chat composes, in pixels. */
const WAVE = [8, 14, 20, 12, 18, 10, 15];

/** A silent picture of the editor, in which a song is made in three steps. */
export function SongFilm({
  opensOnSong = false,
  onPlayingChange,
}: {
  /** Whether the finished song is what people see first, before the film starts over. */
  opensOnSong?: boolean;
  /** Told when it starts and stops, and once at the start, for what moves along with it. */
  onPlayingChange?: (isPlaying: boolean) => void;
}) {
  const world = useRef<HTMLDivElement>(null);
  const timeline = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const pointer = useRef<SVGSVGElement>(null);
  const recording = useRef<HTMLDivElement>(null);
  const range = useRef<HTMLDivElement>(null);
  const { picture, isPlaying, isStill, showStep, togglePlaying } = useFilm({
    world,
    timeline,
    playhead,
    pointer,
    recording,
    range,
    opensOnSong,
  });
  useEffect(() => onPlayingChange?.(isPlaying), [isPlaying, onPlayingChange]);
  const { step, chat, hasParts, isChanged, isEnding } = picture;

  return (
    <div className="song-film-room">
      <div
        role="img"
        aria-label={DESCRIPTION}
        className={cn("song-film", !isPlaying && "is-paused")}
      >
        <div className="song-film-stage">
          <div
            ref={world}
            className="absolute inset-0 origin-top-left bg-(--color-bg-surface) text-(--color-text-primary)"
          >
            <div className="grid h-7 grid-cols-[76px_minmax(0,1fr)] bg-(--color-bg-raised) text-caption text-(--color-text-secondary)">
              <div ref={timeline} className="relative col-start-2 grid grid-cols-8 items-center">
                {BAR_NUMBERS.map((bar) => (
                  <span key={bar} className="pl-1.5 tabular-nums">
                    {bar}
                  </span>
                ))}
                <div
                  ref={range}
                  className={cn(
                    "absolute right-0 bottom-0 left-1/2 h-1 origin-left rounded-full bg-(--color-warning-solid) transition-opacity duration-250",
                    (step !== 2 || isEnding) && "opacity-0",
                  )}
                />
              </div>
            </div>
            <Track track={RECORDING} clipRef={recording} isEnding={isEnding} />
            {GENERATED_TRACKS.map((track) => (
              <Track
                key={track.name}
                track={track}
                isGenerated
                isWaiting={!hasParts}
                isChanged={isChanged}
                isComposing={chat.kind === "composing"}
                isEnding={isEnding}
              />
            ))}
            <div className="absolute top-7 right-0 bottom-[76px] left-[76px] overflow-hidden">
              <div
                ref={playhead}
                className={cn("size-full border-l-2 border-(--playhead)", isStill && "opacity-0")}
                // Where a page made on a server shows it, until the film runs.
                style={{ transform: playheadAt(opensOnSong ? STILL : 0) }}
              />
            </div>
            <Chat chat={chat} />
            <svg
              ref={pointer}
              viewBox="0 0 20 20"
              className="absolute top-0 left-0 size-5"
              style={{ opacity: 0 }}
            >
              <path
                d="M2 1.5l5.2 15.2 2.7-6.4 6.5-2.6z"
                className="fill-(--color-text-primary) stroke-(--color-bg-page)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 border-t border-(--color-border) px-3">
        <ol className="grid flex-1 grid-cols-3 gap-2">
          {FILM_STEPS.map(({ name }, index) => (
            <li key={name} className="flex flex-col gap-1 pb-1.5">
              <span
                className={cn(
                  "h-0.5 rounded-full transition-colors duration-250",
                  index === step ? "bg-(--color-accent-solid)" : "bg-(--color-border-strong)",
                )}
              />
              <Button
                type="button"
                className="song-film-step"
                variant={index === step ? "ghost" : "quiet"}
                aria-current={index === step ? "step" : undefined}
                onClick={() => showStep(index)}
              >
                {name}
              </Button>
            </li>
          ))}
        </ol>
        <Button
          type="button"
          variant="quiet"
          size="icon"
          aria-label={isPlaying ? "Pause the animation" : "Play the animation"}
          onClick={togglePlaying}
        >
          {isPlaying ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
      </div>
    </div>
  );
}

function Track({
  track,
  clipRef,
  isGenerated = false,
  isWaiting = false,
  isChanged = false,
  isComposing = false,
  isEnding,
}: {
  track: FilmTrack;
  clipRef?: Ref<HTMLDivElement>;
  isGenerated?: boolean;
  /** Its clips are still to come. */
  isWaiting?: boolean;
  isChanged?: boolean;
  /** Whether the chat is making something. Once the track has clips, that is only its changed bars. */
  isComposing?: boolean;
  isEnding: boolean;
}) {
  const clips = (isChanged && track.changedClips) || track.clips;
  return (
    <div
      className="grid h-[62px] grid-cols-[76px_minmax(0,1fr)] border-t border-(--color-border)"
      style={{ "--film-track": track.color }}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className="w-[5px] self-stretch bg-(--film-track)" />
        <span className={cn("transition-opacity duration-300", isWaiting && "opacity-70")}>
          {track.name}
        </span>
      </div>
      <div className="song-film-lane relative">
        <div
          className={cn(
            "absolute inset-0 transition-opacity duration-300",
            isEnding && "opacity-0",
          )}
        >
          {!isWaiting &&
            clips.map(({ name, fromBar, toBar, viewBox, path }) => (
              <div
                key={name}
                ref={clipRef}
                className={cn(
                  "song-film-clip",
                  isGenerated && "is-new",
                  fromBar > 0 && "is-marked",
                )}
                style={{ "--from-bar": fromBar, "--bars": toBar - fromBar }}
              >
                <span className="absolute top-1 left-[7px] flex items-center gap-1.5 text-caption leading-4 font-medium">
                  {isGenerated && <span className="song-film-ai">AI</span>}
                  {name}
                </span>
                <svg
                  viewBox={viewBox}
                  preserveAspectRatio="none"
                  className="absolute top-5 left-0 h-[calc(100%-22px)] w-full"
                >
                  <path fill="currentColor" d={path} />
                </svg>
              </div>
            ))}
          {isComposing && (isWaiting || track.changedClips) && (
            <div className={cn("song-film-composing", !isWaiting && "is-over-bars")} />
          )}
        </div>
      </div>
    </div>
  );
}

function Chat({ chat }: { chat: FilmChat }) {
  return (
    <div className="absolute right-[3%] bottom-4 left-[42%] flex h-11 items-center gap-2.5 overflow-hidden rounded-xl border border-(--color-border-strong) bg-(--color-bg-raised) pr-1.5 pl-3.5 text-sm whitespace-nowrap">
      {chat.kind === "empty" && (
        <span className="text-(--color-text-secondary)">Ask Composer anything…</span>
      )}
      {chat.kind === "typing" && (
        <span>
          {chat.text}
          <span className="song-film-caret ml-px inline-block h-4 w-0.5 bg-current align-[-3px]" />
        </span>
      )}
      {chat.kind === "composing" && (
        <>
          <span className="flex h-5 items-center gap-0.75">
            {WAVE.map((height, index) => (
              <span
                key={index}
                className="song-film-wave"
                style={{
                  "--height": `${height}px`,
                  "--bar": index,
                  "--color": `var(--logo-${index})`,
                }}
              />
            ))}
          </span>
          <span className="text-(--color-text-secondary)">Composing</span>
        </>
      )}
      {chat.kind === "answered" && (
        <span className="song-film-answer flex items-center gap-2">
          <Check className="size-3.5" />
          {chat.text}
        </span>
      )}
      <span
        className={cn(
          "ml-auto grid size-[30px] shrink-0 place-items-center rounded-lg text-(--color-text-on-accent) transition-colors",
          chat.kind === "typing" ? "bg-(--color-accent-solid)" : "bg-(--color-control-fill)",
        )}
      >
        <ArrowUp className="size-4" />
      </span>
    </div>
  );
}
