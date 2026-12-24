import { describe, expect, it } from "vitest";
import { MAX_LYRICS_LENGTH } from "@composer/desktop/shared/music-generation-provenance";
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

  it("cuts lyrics that are too long to save", () => {
    const lyrics = parseLyriaLyrics(`## Verse\n${"la ".repeat(MAX_LYRICS_LENGTH)}`);
    expect(lyrics!.length).toBeLessThanOrEqual(MAX_LYRICS_LENGTH);
  });
});
