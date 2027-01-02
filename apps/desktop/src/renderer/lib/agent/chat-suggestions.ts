import type { Project, Track } from "@composer/song";
import { formatBars } from "@composer/song/format-bars";
import { getInstrument } from "@composer/song/instruments";
import { barBeats } from "@composer/song/time-signature";
import { isVocalName } from "@/lib/music/layer-mix";

/** Something to ask for, in an empty chat. */
export interface ChatSuggestion {
  text: string;
  /** The track it is about. */
  track?: Track;
  isSung?: boolean;
}

const FIRST_REQUESTS: ChatSuggestion[] = [
  { text: "Make a dusty lo-fi beat at 80 BPM" },
  { text: "Write a love song for piano and one voice", isSung: true },
  { text: "Make a funky bass line in E minor" },
  { text: "Make a warm pad that slowly opens up" },
];

const MOST = 4;
const FILL_BARS = 4;
/** What a bass line can follow. A track can also have the name of a file, which reads badly in a sentence. */
const LEADING_PART = /guitar|piano|keys|organ|strings|synth|chords/i;

const plays = (track: Track, part: "drums" | "bass") =>
  new RegExp(part === "drums" ? "drum|beat|percussion" : part, "i").test(track.name) ||
  (track.kind === "midi" && getInstrument(track.instrumentId).category === part);

/** In the second four bars of a clip, so that there is a beat for the fill to break. */
function drumFill(track: Track, beatsPerBar: number): ChatSuggestion | undefined {
  for (const { startBeat, durationBeats } of track.clips) {
    const startBar = Math.ceil(startBeat / beatsPerBar) + FILL_BARS;
    const endBar = startBar + FILL_BARS;
    if (endBar * beatsPerBar <= startBeat + durationBeats) {
      return { text: `Give ${formatBars({ startBar, endBar })} a new drum fill`, track };
    }
  }
  return undefined;
}

/** A track that has nothing on it yet is no part of the song. */
export const isSongEmpty = ({ tracks }: Pick<Project, "tracks">) => tracks.every(({ clips }) => clips.length === 0);

/** What this song could use next, or ways to start one. */
export function chatSuggestions(
  { tracks: allTracks, sections, timeSignature }: Pick<Project, "tracks" | "sections" | "timeSignature">,
  { canSing }: { canSing: boolean },
): ChatSuggestion[] {
  const isPossible = ({ isSung }: ChatSuggestion) => canSing || !isSung;
  const tracks = allTracks.filter(({ clips }) => clips.length > 0);
  if (isSongEmpty({ tracks })) return FIRST_REQUESTS.filter(isPossible);
  const drums = tracks.find((track) => plays(track, "drums"));
  const vocals = tracks.find(({ name }) => isVocalName(name));
  const leading = tracks.find((track) => track !== vocals && LEADING_PART.test(track.name));
  const leadingPart = leading && LEADING_PART.exec(leading.name)![0].toLowerCase();
  const secondVerse = sections.some(({ name }) => /^verse 2$/i.test(name));
  const suggestions: (ChatSuggestion | false | undefined)[] = [
    !tracks.some((track) => plays(track, "bass")) && {
      text: `Add a bass line that follows the ${leadingPart ?? "song"}`,
      track: leading,
    },
    drums ? drumFill(drums, barBeats(timeSignature)) : { text: "Add drums that fit this song" },
    vocals && { text: "Bring the vocals forward", track: vocals },
    vocals && secondVerse && { text: "Sing a sadder second verse", track: vocals, isSung: true },
    !tracks.some(({ name }) => /\bpad\b/i.test(name)) && { text: "Add a warm pad that slowly opens up" },
    { text: "What could make this song feel bigger?" },
  ];
  return suggestions.filter((suggestion) => !!suggestion).filter(isPossible).slice(0, MOST);
}
