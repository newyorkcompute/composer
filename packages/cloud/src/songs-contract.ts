import { z } from "zod";

import { SONG_COVERS } from "./song-covers";

/** As base64. At this size a picture takes about a tenth of it. */
const MAX_COVER_PICTURE_CHARS = 2_000_000;

/** Whose models can make music in Composer. */
export const MUSIC_COMPANIES = ["google", "elevenlabs", "acemusic", "mureka", "openai"] as const;
export type MusicCompany = (typeof MUSIC_COMPANIES)[number];

/** What Supabase lets through for one song, in the songs bucket. */
export const MAX_SONG_BYTES = 31_457_280;
export const MAX_SONG_SECONDS = 1200;
export const MAX_LOUDNESS_STEPS = 400;

/** How many characters someone can type about a song. */
export const SONG_TEXT_LIMITS = { artistName: 60, title: 120, genre: 40, description: 1000, lyrics: 5000 } as const;

/** The name that others see, on someone's page and beside their comments. */
export const profileNameSchema = z.string().trim().min(1).max(SONG_TEXT_LIMITS.artistName);

/** What the app sends to publish a song, before the file. */
export const publishSongSchema = z.object({
  /** Used for people who haven't published or commented before. */
  artistName: profileNameSchema,
  title: z.string().trim().min(1).max(SONG_TEXT_LIMITS.title),
  description: z.string().trim().max(SONG_TEXT_LIMITS.description),
  lyrics: z.string().trim().max(SONG_TEXT_LIMITS.lyrics),
  /** Versions of the app before 0.1.8 don't send it. */
  genre: z.string().trim().max(SONG_TEXT_LIMITS.genre).default(""),
  cover: z.enum(SONG_COVERS),
  /** Their own picture, which shows instead of `cover`: a JPEG as base64. Versions of the app before 0.1.11 don't send it. */
  coverPicture: z.string().min(1).max(MAX_COVER_PICTURE_CHARS).optional(),
  seconds: z.number().positive().max(MAX_SONG_SECONDS),
  /** From start to end, 0 to 100, to draw the song's wave. */
  loudness: z.array(z.int().min(0).max(100)).min(1).max(MAX_LOUDNESS_STEPS),
  /** Whose models made parts of the song. */
  aiCompanies: z.array(z.enum(MUSIC_COMPANIES)).max(MUSIC_COMPANIES.length),
  /** False keeps it off their page, so that only people with the link find it. */
  isListed: z.boolean(),
  /** That they made it, or may publish everything in it. */
  hasRights: z.literal(true),
});
export type PublishSongRequest = z.infer<typeof publishSongSchema>;

/** Where to send the file, with PUT. After that, `POST /api/songs/<id>` publishes the song. */
export const songUploadSchema = z.object({ id: z.string(), uploadUrl: z.url() });
export type SongUpload = z.infer<typeof songUploadSchema>;

export const publishedSongSchema = z.object({ url: z.url() });
export type PublishedSong = z.infer<typeof publishedSongSchema>;
