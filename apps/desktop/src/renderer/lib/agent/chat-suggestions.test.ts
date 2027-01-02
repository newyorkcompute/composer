import { describe, expect, it } from "vitest";

import { DEFAULT_AUDIO_CLIP_FIELDS, type Project, type Track } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { createEmptyAudioTrack } from "@composer/song/helpers";
import { chatSuggestions } from "./chat-suggestions";

const track = (name: string, startBar = 0, bars = 16): Track => ({
  ...createEmptyAudioTrack(name),
  clips: [
    {
      ...DEFAULT_AUDIO_CLIP_FIELDS,
      id: name,
      trackId: name,
      name,
      startBeat: startBar * 4,
      durationBeats: bars * 4,
      assetPath: "assets/a.wav",
      locked: false,
    },
  ],
});
const texts = (tracks: Track[], song: Partial<Project> = {}, canSing = true) =>
  chatSuggestions({ ...EMPTY_PROJECT, ...song, tracks }, { canSing }).map(({ text }) => text);

describe("chatSuggestions", () => {
  it("suggests what a song could start with until a track has something on it", () => {
    expect(texts([])).toContain("Make a dusty lo-fi beat at 80 BPM");
    expect(texts([createEmptyAudioTrack("Lead vocal")])).toEqual(texts([]));
  });

  it("suggests nothing to sing with a service that can't", () => {
    const sections = [{ id: "v2", name: "Verse 2", startBar: 16, endBar: 24 }] as Project["sections"];
    for (const tracks of [[], [track("Lead vocal"), track("Bass"), track("Drums", 12)]]) {
      expect(texts(tracks, { sections }).join()).toMatch(/love song|Sing/);
      expect(texts(tracks, { sections }, false).join()).not.toMatch(/love song|Sing/);
    }
  });

  it("names the parts that the song has, and where its drums play", () => {
    const sections = [{ id: "v2", name: "Verse 2", startBar: 16, endBar: 24 }] as Project["sections"];
    expect(texts([track("Lead vocal"), track("Electric guitar"), track("Drums", 12)], { sections })).toEqual([
      "Add a bass line that follows the guitar",
      "Give bars 17–20 a new drum fill",
      "Bring the vocals forward",
      "Sing a sadder second verse",
    ]);
  });

  it("does not ask for a part that is there, or a fill where there is no room", () => {
    const suggested = texts([track("Bass"), track("Drum loop", 0, 4), track("Warm Pad")]).join();
    expect(suggested).not.toMatch(/bass line|fill|Add drums|verse|pad/);
    // Eight bars long, but only seven of them are whole.
    expect(texts([track("Drums", 0.25, 8)]).join()).not.toMatch(/fill/);
  });

  it("leaves the name of a file out of the sentence", () => {
    expect(texts([track("take_03-final")])).toContain("Add a bass line that follows the song");
  });
});
