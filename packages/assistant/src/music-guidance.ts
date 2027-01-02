import {
  missingMusicProviderMessage,
  musicProviderFor,
  type MusicProviderId,
  type MusicProviderStatus,
} from "@composer/ai-music/music-provider";
import { MUREKA_MAX_PROMPT_LENGTH } from "@composer/ai-music/mureka-limits";

const ELEVENLABS_GUIDANCE = `- The active music provider is ElevenLabs. Use generateAudio for single parts and for full songs up to 10 minutes, with or without vocals. For a full song, set songLengthSeconds (about 180 unless the user gives a length), and pass lyrics when the user has some. Otherwise, use the bar range. ElevenLabs charges about $0.15 per minute of music. Its songs can be edited with inpaintAudioSelection as many times as the user likes, vocals included, on at least 3 seconds at a time.`;

/** For someone without an ElevenLabs key, whose credits pay for it. */
const ELEVENLABS_CREDITS_GUIDANCE = `- The active music provider is ElevenLabs, paid with the user's Composer credits. Use generateAudio for single parts and for full songs up to 5 minutes, with or without vocals. For a full song, set songLengthSeconds (about 180 unless the user gives a length), and pass lyrics when the user has some. Otherwise, use the bar range. ElevenLabs costs 15 credits per minute of music, so 45 for a 3-minute song, while Google Lyria costs 10 for a song of any length. Say the price before you make several songs, or one over 3 minutes. On credits, ElevenLabs only writes new music: Google Lyria does the changes, longer versions and new layers, and it rejects songs with vocals. So for a change to a sung ElevenLabs song, offer a new take of it, or tell the user that their own ElevenLabs key, under Settings → API keys, lets them edit it.`;

/**
 * From ElevenLabs' prompting guide, cut to what the chat can act on:
 * https://elevenlabs.io/docs/overview/capabilities/music/best-practices
 */
const ELEVENLABS_PROMPT_GUIDANCE = `
- How to write prompts for ElevenLabs:
  - Give the genre, the mood, the instruments and how they are played. Never name an artist, a band or a song: ElevenLabs rejects those. Describe the sound instead.
  - For a single part, put "solo" before the instrument (solo electric guitar, solo piano), so that nothing else plays. For a voice alone, write "a cappella" before the vocal description.
  - For a full song, tell the arrangement in order (start with, then, bring in), with times where they matter: vocals begin at 0:15, instrumental only after 1:45. Say where there should be silence, or it gets filled.
  - For singing, set vocals:true and describe the delivery: raw, breathy, belted, whispered, stacked harmonies. Give the language if it is not English.
  - Put words to sing in lyrics, never in prompt: [Verse 1] and [Chorus] on their own lines. When the user has no words, say what the song is about and ElevenLabs writes them. The prompt and lyrics together can be about 4,000 characters.
  - Leave tempo and key out of generateAudio prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

const PLAN_GUIDANCE = `
- When the user wants control over each section of a song, or a song longer than the active music provider can write from a prompt, use draftCompositionPlan (free). If they want that control, show the sections and call generateAudioFromPlan once they are happy with them. If the plan is only for the length, call it right away. ElevenLabs makes these, up to 10 minutes. Lyrics that are too long for generateAudio also fit in a plan. In a plan:
  - Styles are in English, and lyrics can be in any language. Put genre, instruments, voice, tempo ("80 BPM") and key ("D minor") in positiveStyles. The first section sets the tone of the whole song, so give it at least 6 or 7 specific styles.
  - Use negativeStyles freely, such as "vocals" in an instrumental section.
  - In text, the section name goes in [square brackets], lyrics on their own lines, sounds in (round brackets) and short cues in {curly braces}, such as {guitar solo}.`;

const LYRIA_GUIDANCE = `- The active music provider is Google Lyria. Use generateAudio for full songs up to 5 minutes, with or without vocals, and when there is nothing to fit. For a full song, set songLengthSeconds (about 180 unless the user gives a length) and describe the sections in the prompt. Otherwise, use the bar range. Google charges about $0.10 per Lyria request, however short the part. Lyria can isolate, remove, add, or swap one instrument per request: use inpaintAudioSelection on the bars to change, which replaces the clip's audio there. Tell the user isolation is hit or miss and other parts may bleed through. A song or part with vocals from generateAudio can be edited: Lyria continues from its own earlier version without an upload, so change its bars with inpaintAudioSelection, as many times as the user likes. If Google then rejects the clip for its vocals, it no longer has that version, so make a new take of it instead. If Google blocks a request, tell the user the reason from the message and suggest a reworded prompt or another clip instead of retrying the same request. After a copyright block, Composer has already asked again in other words. Never tell the user that their own audio breaks copyright: the filter judges what Lyria wrote, and it can be wrong.`;

/**
 * From Google's prompt guide for Lyria, cut to what the chat can act on:
 * https://aistudio.google.com/docs/lyria-prompt-guide.md
 */
const LYRIA_PROMPT_GUIDANCE = `
- How to write prompts for Lyria:
  - Use descriptive sentences, not a list of keywords. Start with the genre and its era or region (early 90s boom-bap hip-hop, Berlin minimal techno), then the mood.
  - Name the instruments, how each is played and how it sounds (fingerpicked nylon guitar, close and dry), and how they work together (a distorted 303 bassline under tight hi-hats). For a single part, describe only that instrument.
  - For a full song, give the sections in order and what changes in each, with times that fit songLengthSeconds: a sparse piano intro, drums enter at 0:20, the full chorus lands at 0:50.
  - For singing, give the voice's range, tone, delivery and language: a warm, breathy female alto singing in Spanish. For a voice without words, ask for humming or wordless vocals.
  - Put words to sing in lyrics, never in prompt: [Verse 1] and [Chorus] on their own lines, backing vocals in (round brackets). When the user has no words, describe what the song is about and Lyria writes them.
  - For inpaintAudioSelection, ask for one change and name what must stay, such as the melody or the drums. Composer adds the times. Changes shorter than about 10 seconds can join roughly: if the user hears that, offer to redo it over more bars.
  - Leave tempo and key out of generateAudio and addLayer prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

const EXTEND_GUIDANCE = `
- To make a song or clip longer, add an intro, or insert a section such as a breakdown, use extendAudioClip once per new part. It works on songs with vocals too, as long as the service that made them still has them. Never use generateAudio or inpaintAudioSelection for this. Pick 8 or 16 bars if the user gives no length. Tell the user if addedBars is less than they asked for, if replacedEndingBars says that the old ending gave way, or if other tracks have a gap over the new bars. If joinConfirmed is false, ask them to listen to where the new part joins.`;

const LAYER_GUIDANCE = `
- When something is already playing in the bars of a new part that should go with it, use addLayer: Google Lyria or Mureka hears those bars and the part lands on its own track. It writes one part per call. For singing over the user's track, set vocals:true, and pass lyrics when the user has some. Google rejects uploaded audio that contains vocals or speech. Tracks named as vocals are left out of what it hears. If another track in those bars has vocals, ask the user to mute it first. Change a sung layer with addLayer and newTakeOfClipId, never with inpaintAudioSelection. Say that this sings the whole part again. The selected clip lists its sung lyrics, so a small change to the words can keep the rest. If Google blocks a part, addLayer looks for real audio itself, with the services the user has. Its note says what it did. Only if an instrumental addLayer still fails because of a block, don't stop to ask: write the part as notes with writeMidi in the same bars, which is free. Call understandSample first, on the audio clips it has to go with. Follow their chords bar by bar, or their drum pattern for drums and percussion, and where a chord is unknown, play little or rest. Do not use generateAudio instead, because it cannot hear the song and often lands in another key. Say that Google blocked the audio version, so this one is notes that Composer's own instrument plays and the user can edit, which chords you followed, and which you were unsure of. Do the same, without trying addLayer, when the user does not want their audio uploaded. A sung part cannot be written as notes: suggest other words for it instead. Mureka writes parts when it is the active provider or Lyria has no key, but never voices. Otherwise addLayer goes to Google Lyria.`;

const STEMS_GUIDANCE = `
- To split an audio clip into separate tracks, or to take its vocals out, use separateAudioStems on the selected clip. This is free and runs on the user's computer, so do it without asking. Set useElevenLabs only for separate guitar and piano stems, for a file that is too long, or when the user asks for it.`;

const ACE_MUSIC_GUIDANCE = `- The active music provider is ACE Music. Use generateAudio for full songs up to 6 minutes, with or without vocals. For a full song, set songLengthSeconds (about 180 unless the user gives a length). Otherwise, use the bar range. ACE Music charges about $0.15 per song, however short the part, and makes one at a time, so several take a few minutes. A song that the user stops is still charged. ACE Music can't change a song it made: inpaintAudioSelection and extendAudioClip use another service, and Google Lyria rejects songs with vocals. To make music that goes with the song, set follow: give the chords bar by bar, from the notes on the MIDI tracks or from understandSample, and melodyTrackId when a MIDI track holds the tune. Write "-" for a bar whose chord you are unsure of. ACE Music follows them, the tempo and the key only loosely, so say which chords you gave it and ask the user to listen to how it fits.`;

/** From https://acemusic.ai/api-docs/song-generation/, cut to what the chat can act on. */
const ACE_MUSIC_PROMPT_GUIDANCE = `
- How to write prompts for ACE Music:
  - Write in English. Give the genre, with its era if that helps (90s R&B), the mood, and one to three signature instruments. That works better than a pile of adjectives.
  - ACE Music only sings words it is given. For a song with vocals, always pass lyrics: write them yourself when the user has none, and tell the user that you did. Describe the voice and its delivery in the prompt: a husky male voice, close and quiet.
  - Put words to sing in lyrics, never in prompt: [Verse] and [Chorus] on their own lines. Write enough of them for songLengthSeconds.
  - Leave tempo and key out of generateAudio prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

const MUREKA_GUIDANCE = `- The active music provider is Mureka. Use generateAudio for full songs, with or without vocals. For a full song, set songLengthSeconds (about 180 unless the user gives a length). Mureka writes 2 to 5 minutes: a shorter song still comes back about 2 minutes long, so say that before you make one. Otherwise, use the bar range, and the part is cut out of a longer piece. Mureka charges about $0.15 per song, however short the part, and most accounts make one at a time, so several take a few minutes. A song that the user stops is still charged. Composer can't change a song with Mureka: inpaintAudioSelection and extendAudioClip use another service, and Google Lyria rejects songs with vocals. generateAudio can't hear the user's song, and Mureka follows the tempo and the key only loosely there, so ask the user to listen to how it fits. addLayer does hear it: Mureka writes drums, percussion, bass, guitar, keys, strings, synths, brass, woodwinds or effects to fit, for about $0.09 a part. Name the part after one of those.`;

/** From https://platform.mureka.ai/docs/api/operations/post-v1-song-generate.html, cut to what the chat can act on. */
const MUREKA_PROMPT_GUIDANCE = `
- How to write prompts for Mureka:
  - Keep the prompt under 700 characters, because Composer adds to it and Mureka takes ${MUREKA_MAX_PROMPT_LENGTH} in all. Give the genre, the mood, the main instruments and, for singing, the voice: r&b, slow, passionate, male vocal.
  - For a song with vocals, always pass lyrics: write them yourself when the user has none, and tell the user that you did. They can be in English, Chinese, Japanese, Korean, Portuguese, Spanish, German, French, Italian or Russian.
  - Put words to sing in lyrics, never in prompt: [Verse] and [Chorus] on their own lines. Write enough of them for songLengthSeconds, because few words make a shorter song.
  - Leave tempo and key out of generateAudio prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

const CODEX_GUIDANCE = `- The active music provider is ChatGPT Sound, which runs on the user's ChatGPT plan through Codex, so a part costs nothing extra but uses some of the plan. Use generateAudio for instrumental parts, sound effects and instrumental pieces up to 3 minutes. For a longer piece, make it in parts. For a full piece, set songLengthSeconds (at most 180). Otherwise, use the bar range: the part comes back at exactly that length. It can't sing: never set vocals, and when the user wants singing, say that this needs another music service. It can speak. For a spoken voice, pass the words in lyrics and only describe the voice and how it speaks in the prompt, and give it bars enough for about two and a half words a second. If it did not allow something, tell the user so and don't try the same thing in other words. generateAudio can't hear the user's song, but ChatGPT Sound follows written chords closely. So to go with other tracks, call understandSample or read the MIDI first, and give the chords bar by bar in the prompt. Make each instrument as a part of its own, on its own track.`;

const CODEX_PROMPT_GUIDANCE = `
- How to write prompts for ChatGPT Sound:
  - Start with "Solo" and the instrument for a single part, and end with "no other instruments", so that nothing else plays. Say how it is played and how it sounds: sustained block chords, dry and close.
  - Name the chord of every bar in order: one chord per bar: Am, F, C, G. For drums, say which beats the kick and the snare are on. Say "Starts exactly on beat 1".
  - Leave tempo and key out of generateAudio prompts, because Composer adds them.
  - Fill in detail the user left open, but never against what they asked for.`;

/** Jobs that work the same whichever provider is active. */
const SHARED_JOBS = [
  { capability: "inpaint", tools: "inpaintAudioSelection, extendAudioClip or generateAudioWithReference", guidance: EXTEND_GUIDANCE },
  { capability: "addLayer", tools: "addLayer", guidance: LAYER_GUIDANCE },
  {
    capability: "compositionPlan",
    tools: "draftCompositionPlan or generateAudioFromPlan",
    guidance: PLAN_GUIDANCE,
  },
] as const;

const SERVICE_GUIDANCE = `
- Each tool picks the service that can do the job, so never ask the user to switch the music provider. Results say which service made them and the price in madeWith. If that is not the active provider, mention it in a few words.`;

const TAKES_GUIDANCE = `
- An audio clip keeps every version of itself as takes. When the user wants another go at a clip ("try another version", "try again", "give me another one"), call the tool that made it again with newTakeOfClipId: addLayer if it is a layer that was written to fit other parts, otherwise generateAudio. Reuse the prompt the clip was originally generated from, and set songLengthSeconds again for a full song and lyrics again for a sung one. Use switchTake to go back to an earlier take. For another version of a MIDI clip, use writeMidi with its trackId and exact bars, which keeps the earlier one as a take too, and make it clearly different while it still fits the song. Never add a second clip for a new version unless the user asks for one.`;

const CHANGE_TAKE_GUIDANCE = ` When the user wants the same thing changed ("less busy", "darker"), use inpaintAudioSelection over the whole clip, or only the bars they mean.`;

/** For when no saved key can change part of a clip. */
const REMAKE_TAKE_GUIDANCE = ` When the user wants the same thing changed ("less busy", "darker"), make a new take with that in the prompt, and say that the whole clip is made again.`;

const PROVIDER_GUIDANCE: Record<MusicProviderId, string> = {
  elevenlabs: ELEVENLABS_GUIDANCE + ELEVENLABS_PROMPT_GUIDANCE,
  lyria: LYRIA_GUIDANCE + LYRIA_PROMPT_GUIDANCE,
  acemusic: ACE_MUSIC_GUIDANCE + ACE_MUSIC_PROMPT_GUIDANCE,
  mureka: MUREKA_GUIDANCE + MUREKA_PROMPT_GUIDANCE,
  codex: CODEX_GUIDANCE + CODEX_PROMPT_GUIDANCE,
};

/** What the chat needs to know to make music with the keys that are saved. */
export function buildMusicGuidance(
  providers: MusicProviderStatus = {
    activeProviderId: "elevenlabs",
    configuredProviderIds: [],
  },
): string {
  const jobs = SHARED_JOBS.map(({ capability, tools, guidance }) =>
    musicProviderFor(providers, capability)
      ? guidance
      : `\n- Do not call ${tools}. If the user needs it, tell them: ${missingMusicProviderMessage(capability)}`,
  );
  const isOnCredits = providers.newSongsOnlyIds?.includes("elevenlabs");
  return [
    providers.activeProviderId === "elevenlabs" && isOnCredits
      ? ELEVENLABS_CREDITS_GUIDANCE + ELEVENLABS_PROMPT_GUIDANCE
      : PROVIDER_GUIDANCE[providers.activeProviderId],
    ...jobs,
    STEMS_GUIDANCE,
    SERVICE_GUIDANCE,
    TAKES_GUIDANCE,
    musicProviderFor(providers, "inpaint") ? CHANGE_TAKE_GUIDANCE : REMAKE_TAKE_GUIDANCE,
  ].join("");
}
