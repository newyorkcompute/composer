import type { LogoCompany } from "@composer/ui/components/company-logo";
import type { PlayerSong } from "@/components/songs/Player";
import { LOUDNESS } from "./loudness";

/** Its page on heycomposer.com is /songs/<id>. */
export interface DemoSong extends PlayerSong {
  genre: string;
  /** The model that wrote it, and whose it is. */
  model: string;
  company: LogoCompany;
  description: string;
  lyrics: string;
}

/** The songs are also on this person's page. */
export const DEMO_ARTIST = { name: "Sid", handle: "sid" };

/** CREDITS.md says how they were made, and on what terms. */
export const DEMO_SONGS: DemoSong[] = [
  {
    id: "vpfCbdE978k",
    title: "Easy Now",
    genre: "Afrobeats",
    model: "ElevenLabs",
    company: "elevenlabs",
    description: "Sung by a man over plucked guitar, shakers and a log drum.",
    lyrics: `You walk in slow and the whole room turns
Gold on your wrist, nothing to prove
I had a plan, let the whole plan burn
I only came here to move with you

Easy now, easy now
No need to hurry, we’ll figure it out
Easy now, easy now
Dance with me till the sun goes down`,
    artist: DEMO_ARTIST,
    cover: "easy-now",
    cover_picture: null,
    loudness: LOUDNESS["easy-now"],
    url: new URL("./easy-now.mp3", import.meta.url).href,
    seconds: 75,
  },
  {
    id: "lfUll511Z4U",
    title: "Last Light On",
    genre: "Cinematic",
    model: "Google Lyria",
    company: "google",
    description: "Sung by a man over piano, strings, a choir and big drums.",
    lyrics: `Snow on the harbor, boats coming in
One lamp burning where the dark begins
I kept the door and I kept the flame
I know your step, and you know my name

So leave the last light on
Leave it till the night is gone
However far, however long
I’ll find my way to the last light on`,
    artist: DEMO_ARTIST,
    cover: "last-light-on",
    cover_picture: null,
    loudness: LOUDNESS["last-light-on"],
    url: new URL("./last-light-on.mp3", import.meta.url).href,
    seconds: 74,
  },
  {
    id: "cYIVBnZPCe8",
    title: "Long Way Home",
    genre: "R&B",
    model: "ACE Music",
    company: "acemusic",
    description: "Sung by a woman over electric piano, bass and slow drums.",
    lyrics: `Streetlights hung on an empty avenue
Window down and the night is coming through
Every red light gives me time to think
City in the mirror, fading into pink

So take the long way home with me
Nowhere that we need to be
Turn it up and let it play
We’ll be here till the break of day
Take the long way home`,
    artist: DEMO_ARTIST,
    cover: "long-way-home",
    cover_picture: null,
    loudness: LOUDNESS["long-way-home"],
    url: new URL("./long-way-home.mp3", import.meta.url).href,
    seconds: 59,
  },
  {
    id: "1taeJjU7Vms",
    title: "Stay Till Six",
    genre: "House",
    model: "ElevenLabs",
    company: "elevenlabs",
    description: "Sung by a woman over a steady kick and a deep bass line.",
    lyrics: `Coat on the chair, shoes by the door
You said one song, that was hours ago
Bass in the wall, light on the floor
Nobody here wants to go home

Stay till six, stay till six
Let the morning find us like this
One more song and one more kiss
Stay till six, stay till six`,
    artist: DEMO_ARTIST,
    cover: "stay-till-six",
    cover_picture: null,
    loudness: LOUDNESS["stay-till-six"],
    url: new URL("./stay-till-six.mp3", import.meta.url).href,
    seconds: 75,
  },
  {
    id: "7Az3lo0uND4",
    title: "Rain Check",
    genre: "Lo-fi",
    model: "Google Lyria",
    company: "google",
    description: "Sung by a woman over dusty drums, felt piano and guitar.",
    lyrics: `Kettle’s on, the window’s grey
Cancelled all my plans today
Your old sweater, sleeves too long
Radio playing half a song

Call it a rain check
I’m not going anywhere yet
Let the whole street get wet
Call it a rain check`,
    artist: DEMO_ARTIST,
    cover: "rain-check",
    cover_picture: null,
    loudness: LOUDNESS["rain-check"],
    url: new URL("./rain-check.mp3", import.meta.url).href,
    seconds: 74,
  },
  {
    id: "9QMsWR-1s10",
    title: "Only Loud",
    genre: "Indie rock",
    model: "ACE Music",
    company: "acemusic",
    description: "Sung by a man over jangly guitars and fast live drums.",
    lyrics: `Your brother’s van and a broken tape
We drew the coast on a paper plate
Two summers gone and I know the way
Left at the water, right at the bay

We were never lost, we were only loud
Singing out the window at a sleeping town
If you’re ever back, come and drive me round
We were never lost, we were only loud`,
    artist: DEMO_ARTIST,
    cover: "only-loud",
    cover_picture: null,
    loudness: LOUDNESS["only-loud"],
    url: new URL("./only-loud.mp3", import.meta.url).href,
    seconds: 64,
  },
];

/** The songs as the player needs them, to play one after another. */
export const demoPlaylist = (hasSongPages: boolean) =>
  DEMO_SONGS.map((song) => ({ ...song, hasPage: hasSongPages }));
