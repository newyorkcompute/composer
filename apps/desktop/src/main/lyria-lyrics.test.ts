import { describe, expect, it } from "vitest";
import { MAX_LYRICS_LENGTH } from "@composer/song/music-generation-provenance";
import { parseLyriaLyrics } from "./lyria-lyrics";

describe("parseLyriaLyrics", () => {
  it("keeps the words under their section names", () => {
    expect(
      parseLyriaLyrics(`# Porch Light
> Add a warm, soulful female lead vocal.
> is_full_song: false
> bpm: 110

## Verse

> Introduce an intimate, breathy female lead vocal.

I left the porch light on for you
The kettle sings, the sky turns blue

## Chorus

> The lead vocal continues.

So come on home, come on home
The road is long but not alone

## Outro

> The piano finishes on its own.`),
    ).toBe(`[Verse]
I left the porch light on for you
The kettle sings, the sky turns blue

[Chorus]
So come on home, come on home
The road is long but not alone`);
  });

  it.each([
    ["an instrumental", "# Deep Bass\n> bpm: 122\n\n## A\n\n> The bass sets the groove.\n\n## B\n\n> It varies."],
    ["the clip model's instrumental tag", "<instrumental>"],
    ["notes about a separated voice", "# Untitled\n> Isolate the lead vocal stem.\n> is_unchanged_lyrics: true"],
    ["a question about the request", "# Untitled\nAn inconsistency was found in your request.\n\nPlease clarify which version you prefer:\n1. **Full Mix**\n2. **Acapella Stem**"],
  ])("finds no words in %s", (_name, text) => {
    expect(parseLyriaLyrics(text)).toBeUndefined();
  });

  it("leaves out the times of sections and lines", () => {
    expect(
      parseLyriaLyrics(`## Verse [0:09.8-0:40.9]

> From [0:15.0-0:33.0], drop the drums.

[0:09.8] Streetlights hum along the avenue
[0:17.8] Counting windows

## Outro [0:38]

[0:38] Good night`),
    ).toBe(`[Verse]
Streetlights hum along the avenue
Counting windows

[Outro]
Good night`);
  });

  describe("after an edit", () => {
    const edited = `# Night Drive
> chunk_mask: COPY [0:00.0-0:15.0], EDIT [0:15.0-0:33.0]

## Verse

> Drop the drums.

<unchanged_lyrics>

## Chorus

> New words.

Stay a little longer

## Verse

<unchanged_lyrics>`;

    it("keeps the words of the sections it left alone", () => {
      expect(
        parseLyriaLyrics(
          edited,
          "[Verse [0:10]]\nStreetlights hum\n\n[Chorus]\nStay with me\n\n[Verse]\n[0:41] Headlights fade",
        ),
      ).toBe(
        "[Verse]\nStreetlights hum\n\n[Chorus]\nStay a little longer\n\n[Verse]\nHeadlights fade",
      );
    });

    it.each([undefined, "[Verse]\n<unchanged_lyrics>"])(
      "never shows Lyria's placeholder when the words are not known",
      (source) => {
        expect(parseLyriaLyrics(edited, source)).toBe(
          "[Chorus]\nStay a little longer",
        );
      },
    );
  });

  it("cuts lyrics that are too long to save", () => {
    const lyrics = parseLyriaLyrics(`## Verse\n${"la ".repeat(MAX_LYRICS_LENGTH)}`);
    expect(lyrics!.length).toBeLessThanOrEqual(MAX_LYRICS_LENGTH);
  });
});
