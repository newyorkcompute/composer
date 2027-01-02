/**
 * Makes songs in the real app and checks what comes out.
 * Run it with `npm run test:songs`.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { addNativeEngine } from "../composer-app/app.mjs";
import { copyInspectableApp } from "../composer-app/main-process.mjs";
import { withSongSession } from "./session.mjs";
import { HIT_LEVEL, LEFT_HITS, NOTES, RIGHT_HITS, SONG_SECONDS, TONE_FILE } from "./song.mjs";
import { decodeWav, findStarts, largestDifference, peak } from "./wav.mjs";

/** A new track's volume, and the 3 dB that a centered track loses so panning keeps its loudness. */
const TRACK_LEVEL = 0.85 * Math.SQRT1_2;
/** A quarter of a decibel. */
const LEVEL_TOLERANCE = 0.03;
/** Two hits this close sound like one. */
const HIT_TOLERANCE_SECONDS = 0.001;
/** Stretching softens the very start of a hit. */
const STRETCH_TOLERANCE_SECONDS = 0.02;
/** Piano recordings take a moment to get loud. */
const NOTE_TOLERANCE_SECONDS = 0.03;
/** MP3 and AAC store whole blocks of sound, so a song can end a little later. */
const ENCODER_PADDING_SECONDS = 0.1;
/** What compression may change at any one sample. Sound that is late by one sample changes more. */
const COMPRESSION_LOSS = 0.05;
/** About -60 dB. */
const INAUDIBLE = 0.001;

let app;
let workDir;

before(async () => {
  app = await copyInspectableApp();
  await addNativeEngine(app.executable);
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "composer-songs-"));
});

after(() => {
  app?.remove();
  if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
});

/** Songs play and export with the native engine, unless `usesNativeEngine` is false. */
const openSession = (use, options) =>
  withSongSession({ executable: app.executable, workDir, ...options }, use);

function assertStarts(actual, expected, tolerance, what) {
  const matches =
    actual.length === expected.length &&
    actual.every((start, index) => Math.abs(start - expected[index]) <= tolerance);
  assert.ok(matches, `${what} should start at ${expected} s, but starts at ${actual} s`);
}

function assertLevel(actual, expected, what) {
  assert.ok(
    Math.abs(actual / expected - 1) <= LEVEL_TOLERANCE,
    `${what} should peak at ${expected}, but peaks at ${actual}`,
  );
}

/** Every test has its own apps and files. One core stays free for the apps' other processes. */
const concurrency = Math.max(1, Math.min(4, os.availableParallelism() - 1));

describe("songs", { concurrency }, () => {
  test("an exported song has the right length, timing, loudness and stereo", async () => {
    const song = await openSession(async (session) => {
      await session.importSong();
      await session.panHardRight("Keys");
      return session.exportSong("sound-check.wav");
    });

    assert.equal(song.channels.length, 2);
    assert.equal(song.seconds, SONG_SECONDS);

    const loopEnd = NOTES[0] * song.sampleRate;
    const [loopLeft, loopRight] = song.channels.map((channel) => channel.slice(0, loopEnd));
    const [keysLeft, keysRight] = song.channels.map((channel) => channel.slice(loopEnd));
    const notesInKeys = NOTES.map((note) => note - NOTES[0]);

    // A hit on the wrong side shows up as a start that should not be there.
    assertStarts(findStarts(loopLeft, song.sampleRate), LEFT_HITS, HIT_TOLERANCE_SECONDS, "Left hits");
    assertStarts(findStarts(loopRight, song.sampleRate), RIGHT_HITS, HIT_TOLERANCE_SECONDS, "Right hits");
    assertLevel(peak(loopLeft), HIT_LEVEL * TRACK_LEVEL, "The left side of the loop");
    assertLevel(peak(loopRight), HIT_LEVEL * TRACK_LEVEL, "The right side of the loop");

    assertStarts(findStarts(keysRight, song.sampleRate), notesInKeys, NOTE_TOLERANCE_SECONDS, "Piano notes");
    assert.ok(peak(keysRight) > 0.1 && peak(keysRight) < 1, `Piano peaks at ${peak(keysRight)}`);
    assert.ok(peak(keysLeft) < INAUDIBLE, `Piano panned right leaks ${peak(keysLeft)} to the left`);
  });

  for (const usesNativeEngine of [true, false]) {
    const engine = usesNativeEngine ? "native" : "browser's";
    test(`some bars exported alone sound as they do in the song, with the ${engine} engine`, async () => {
      const { song, bars } = await openSession(
        async (session) => {
          await session.importSong();
          // Its echoes of bar 1 ring on into bar 2.
          await session.addDevice("Loop", "Delay");
          const song = await session.exportSong(`whole-${usesNativeEngine}.wav`);
          await session.selectBars(2, 3);
          return { song, bars: await session.exportBars(`bars-${usesNativeEngine}.wav`, "bars 2–3") };
        },
        { usesNativeEngine },
      );

      const [start, end] = [2, 6].map((seconds) => seconds * song.sampleRate);
      assert.equal(bars.channels[0].length, end - start);
      bars.channels.forEach((channel, side) => {
        assert.ok(peak(channel) > 0.1, `Channel ${side} is silent`);
        const difference = largestDifference(channel, song.channels[side].slice(start, end));
        assert.ok(difference < INAUDIBLE, `Channel ${side} is off by ${difference}`);
      });
    });
  }

  test("a song exported as FLAC, MP3 or M4A sounds like its WAV", async () => {
    const songs = await openSession(async (session) => {
      await session.importSong();
      return {
        wav: await session.exportSong("formats.wav"),
        flac: await session.exportSong("formats.flac", "FLAC"),
        mp3: await session.exportSong("formats.mp3", "MP3"),
        m4a: await session.exportSong("formats.m4a", "M4A"),
      };
    });
    const { wav, flac, ...compressed } = songs;

    assert.equal(flac.seconds, SONG_SECONDS);
    wav.channels.forEach((channel, side) => {
      const difference = largestDifference(channel, flac.channels[side]);
      assert.ok(difference < 1 / 32_768, `FLAC is off by ${difference}`);
    });

    for (const [format, song] of Object.entries(compressed)) {
      assert.equal(song.channels.length, 2);
      assert.ok(
        Math.abs(song.seconds - SONG_SECONDS) < ENCODER_PADDING_SECONDS,
        `${format} lasts ${song.seconds} s`,
      );
      song.channels.forEach((channel, side) => {
        const original = wav.channels[side];
        assertLevel(peak(channel), peak(original), `Channel ${side} of the ${format}`);
        const difference = largestDifference(original, channel);
        assert.ok(difference < COMPRESSION_LOSS, `Channel ${side} of the ${format} is off by ${difference}`);
      });
    }
  });

  test("a filter sweep closes over the loop, and the rest of the song keeps its sound", async () => {
    const saved = path.join(workDir, "Sweep.composer-project");
    const file = path.join(saved, "project.composer");

    const plain = await openSession(async (session) => {
      await session.importSong();
      await session.addDevice("Loop", "Filter");
      await session.saveAs(saved);
      return session.exportSong("plain.wav");
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [track] = contents.project.tracks;
    const cutoffAt = (beat) => 20_000 * (27.5 / 20_000) ** (beat / 8);
    // Over the two bars of the loop, from open to four octaves below its left hits.
    const points = [0, 8].map((beat) => [beat, cutoffAt(beat)]);
    track.automation = [
      {
        target: `insert:filter:highCutHz:${track.inserts[0].id}`,
        enabled: true,
        interpolation: "linear",
        points: points.map(([beat, value], index) => ({ id: `ap-${index}`, beat, value })),
      },
    ];
    fs.writeFileSync(file, JSON.stringify(contents));

    const swept = await openSession(async (session) => {
      await session.open(saved);
      return session.exportSong("swept.wav");
    });

    const levelAt = (song, start) => {
      const [left] = song.channels;
      // Past the click that each hit starts with, which has every frequency in it.
      return peak(left.slice((start + 0.01) * song.sampleRate, (start + 0.4) * song.sampleRate));
    };
    for (const start of LEFT_HITS) {
      const level = levelAt(swept, start) / levelAt(plain, start);
      // What a two-pole low-pass leaves of a hit at 440 Hz.
      const expected = 1 / Math.hypot(1, (440 / cutoffAt(start / 0.5)) ** 2);
      assert.ok(
        Math.abs(level - expected) < 0.05,
        `The hit at ${start} s should keep ${expected} of its level, but keeps ${level}`,
      );
    }

    const notesFrom = (song) => song.channels[0].slice(NOTES[0] * song.sampleRate + song.sampleRate / 4);
    const difference = largestDifference(notesFrom(plain), notesFrom(swept));
    assert.ok(difference < INAUDIBLE, `The piano changed by ${difference}`);
  });

  test("generated audio follows a slower tempo, and an import that keeps its speed plays the same part", async () => {
    const saved = path.join(workDir, "Tempo.composer-project");
    const file = path.join(saved, "project.composer");
    await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [loop, keys] = contents.project.tracks;
    const [clip] = loop.clips;
    keys.mute = true;
    const kept = {
      ...clip,
      id: "kept",
      trackId: "kept-track",
      startBeat: 16,
      durationBeats: 4,
      sourceOffsetBeats: 4,
      alignment: { ...clip.alignment, mode: "keep" },
    };
    contents.project.tracks.push({ ...loop, id: "kept-track", name: "Kept", clips: [kept] });
    clip.alignment = { ...clip.alignment, mode: "trim" };
    clip.generationMetadata = {
      provider: "lyria",
      modelId: "lyria-3-clip-preview",
      prompt: "Hits",
      generatedAt: "2026-01-01T00:00:00.000Z",
      barRange: { startBar: 0, endBar: 2 },
      musicLengthMs: 4000,
      outputFormat: "audio/mpeg",
    };
    fs.writeFileSync(file, JSON.stringify(contents));

    const slower = await openSession(async (session) => {
      await session.open(saved);
      await session.setTempo(120, 90);
      await session.waitForAutosave(saved, 90);
      return session.exportSong("slower.wav");
    });
    const starts = slower.channels.map((channel) => findStarts(channel, slower.sampleRate));
    const secondsPerBeat = 60 / 90;
    const keptStart = 16 * secondsPerBeat;
    [LEFT_HITS, RIGHT_HITS].forEach((hits, channel) => {
      const stretched = hits.map((hit) => (hit / 0.5) * secondsPerBeat);
      // The second half of the file, one second and two hits a side, as it was recorded.
      const asRecorded = hits.filter((hit) => hit >= 2).map((hit) => keptStart + hit - 2);
      assertStarts(
        starts[channel],
        [...stretched, ...asRecorded],
        STRETCH_TOLERANCE_SECONDS,
        `Hits on side ${channel}`,
      );
    });
  });

  test("Composer's own effects start in an export, and a tremolo follows the song", async () => {
    const saved = path.join(workDir, "Effects.composer-project");
    const file = path.join(saved, "project.composer");

    const plain = await openSession(async (session) => {
      await session.importSong();
      await session.addDevice("Loop", "Tremolo");
      await session.addDevice("Keys", "Distortion");
      await session.saveAs(saved);
      return session.exportSong("effects-as-added.wav");
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [loop, keys] = contents.project.tracks;
    // One cycle in four seconds, so the hits meet it at different places.
    Object.assign(loop.inserts[0], { rateHz: 0.25, depth: 1, spread: 0 });
    Object.assign(keys.inserts[0], { wet: 0 });
    fs.writeFileSync(file, JSON.stringify(contents));

    const slow = await openSession(async (session) => {
      await session.open(saved);
      return session.exportSong("effects-changed.wav");
    });

    const [left] = slow.channels;
    for (const start of LEFT_HITS) {
      const level = peak(left.slice(start * slow.sampleRate, (start + 0.01) * slow.sampleRate));
      const expected = HIT_LEVEL * TRACK_LEVEL * (0.5 + 0.5 * Math.sin((Math.PI / 2) * start));
      assert.ok(
        Math.abs(level - expected) < 0.01,
        `The hit at ${start} s should peak at ${expected}, but peaks at ${level}`,
      );
    }

    const notesFrom = (song) => song.channels[0].slice(NOTES[0] * song.sampleRate);
    assert.ok(peak(notesFrom(slow)) > 0.05, "The piano is silent");
    const difference = largestDifference(notesFrom(plain), notesFrom(slow));
    assert.ok(difference > 0.05, `The distortion changed the piano by only ${difference}`);
  });

  test("tracks stay in time when devices hold some of them back", async () => {
    const saved = path.join(workDir, "Late.composer-project");
    const file = path.join(saved, "project.composer");

    await openSession(async (session) => {
      await session.importSong();
      await session.groupAllTracks();
      await session.addSharedDelay("Group 1");
      await session.saveAs(saved);
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const { project } = contents;
    // They change nothing about the sound, but play it late.
    const late = (id) => ({
      ...{ id, type: "compressor", bypass: false, thresholdDb: 0, ratio: 1, kneeDb: 0 },
      ...{ attackSeconds: 0.01, releaseSeconds: 0.2 },
    });
    const lateLimiter = {
      ...{ id: "l", type: "limiter", bypass: false },
      ...{ gainDb: 0, ceilingDb: 0, releaseSeconds: 0.2 },
    };
    const tremolo = {
      ...{ id: "t", type: "tremolo", bypass: false },
      ...{ rateHz: 2, depth: 0.5, spread: 0.5 },
    };
    const [loop, keys] = project.tracks;
    const [effect] = project.sharedEffects;
    // A clip that starts later than the song loses its first sample, so both exports need one.
    loop.clips[0].startBeat = 0.125;
    loop.inserts = [late("a"), lateLimiter];
    // It has to start its movement with the song all the same.
    keys.inserts = [tremolo];
    delete keys.groupId;
    keys.sends = { [effect.id]: 0.5 };
    project.groups[0].inserts = [late("c")];
    project.masterInserts = [late("d")];
    const exportWith = async (name) => {
      fs.writeFileSync(file, JSON.stringify(contents));
      return openSession(async (session) => {
        await session.open(saved);
        return session.exportSong(name);
      });
    };
    const held = await exportWith("held-back.wav");
    for (const channel of [loop, project.groups[0]]) channel.inserts = [];
    project.masterInserts = [];
    const free = await exportWith("free.wav");

    assert.equal(held.seconds, free.seconds);
    held.channels.forEach((channel, index) => {
      assert.ok(peak(channel) > 0.1, `Channel ${index} is silent`);
      const difference = largestDifference(channel, free.channels[index]);
      assert.ok(difference < INAUDIBLE, `Channel ${index} is off by ${difference}`);
    });
  });

  test("the native engine exports the same song", async () => {
    const saved = path.join(workDir, "Engines.composer-project");
    const browser = await openSession(
      async (session) => {
        await session.importSong();
        await session.panHardRight("Keys");
        await session.groupAllTracks();
        await session.addSharedDelay("Group 1");
        await session.saveAs(saved);
        return session.exportSong("browser.wav");
      },
      { usesNativeEngine: false },
    );
    const native = await openSession(async (session) => {
      assert.ok(await session.usesNativeEngine(), "The native engine is off");
      await session.open(saved);
      return session.exportSong("native.wav");
    });

    assert.equal(native.seconds, browser.seconds);
    native.channels.forEach((channel, index) => {
      assert.ok(peak(channel) > 0.1, `Channel ${index} is silent`);
      const difference = largestDifference(channel, browser.channels[index]);
      assert.ok(difference < INAUDIBLE, `Channel ${index} differs by ${difference}`);
    });
  });

  test("a recorded drum kit takes turns and closes its hi-hat, the same in both engines", async () => {
    const saved = path.join(workDir, "Drums.composer-project");
    const file = path.join(saved, "project.composer");
    await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
    });
    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [loop, keys] = contents.project.tracks;
    loop.mute = true;
    keys.instrumentId = "rock-kit";
    const [clip] = keys.clips;
    const [note] = clip.notes;
    // Two snares, a clap from the 808, and an open hi-hat that the closed one cuts off.
    const hits = [[38, 0], [38, 1], [39, 2], [46, 3], [42, 3.5]];
    clip.notes = hits.map(([pitch, startBeat], index) => ({ ...note, id: `hit-${index}`, pitch, startBeat }));
    fs.writeFileSync(file, JSON.stringify(contents));
    const exportWith = (usesNativeEngine) =>
      openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.open(saved);
          return session.exportSong(`drums-${usesNativeEngine}.wav`);
        },
        { usesNativeEngine },
      );
    const native = await exportWith(true);
    const browser = await exportWith(false);

    const beat = 0.5 * native.sampleRate;
    native.channels.forEach((channel, index) => {
      const during = (from, to) => channel.slice(from * beat, to * beat);
      const turns = largestDifference(during(0, 0.2), during(1, 1.2));
      assert.ok(turns > 0.02, `Both snares on side ${index} sound the same`);
      assert.ok(peak(during(2, 2.2)) > 0.05, `The clap is silent on side ${index}`);
      assert.ok(peak(during(4.2, 5)) < peak(during(3, 3.5)) / 20, `The open hi-hat rings on, side ${index}`);
      const difference = largestDifference(channel, browser.channels[index]);
      assert.ok(difference < INAUDIBLE, `Side ${index} differs by ${difference}`);
    });
  });

  test("a compressor ducks a track when a muted one plays, the same in both engines", async () => {
    const saved = path.join(workDir, "Sidechain.composer-project");
    const file = path.join(saved, "project.composer");
    await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
    });
    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [loop, keys] = contents.project.tracks;
    // Now it has a hit on every note.
    loop.clips[0].startBeat = 8;
    loop.mute = true;
    const exportWith = async (name, usesNativeEngine, sidechainTrackId) => {
      const compressor = {
        ...{ id: "duck", type: "compressor", bypass: false, sidechainTrackId },
        ...{ thresholdDb: -40, ratio: 20, kneeDb: 0, attackSeconds: 0.001, releaseSeconds: 0.05 },
      };
      keys.inserts = sidechainTrackId ? [compressor] : [];
      fs.writeFileSync(file, JSON.stringify(contents));
      return openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.open(saved);
          return session.exportSong(name);
        },
        { usesNativeEngine },
      );
    };
    const plain = await exportWith("not-ducked.wav", true, undefined);
    const native = await exportWith("ducked-native.wav", true, loop.id);
    const browser = await exportWith("ducked-browser.wav", false, loop.id);

    assert.ok(peak(plain.channels[0]) > 0.1, "The piano is silent");
    native.channels.forEach((channel, index) => {
      const ducked = peak(channel) / peak(plain.channels[index]);
      assert.ok(ducked < 0.5, `Side ${index} of the piano still has ${ducked} of its level`);
      assert.ok(peak(channel) > INAUDIBLE, `Side ${index} is silent`);
      assert.equal(channel.length, browser.channels[index].length);
      const difference = largestDifference(channel, browser.channels[index]);
      assert.ok(difference < INAUDIBLE, `The engines differ by ${difference}`);
    });
  });

  test("an effect that someone described follows the song and its curve, the same in both engines", async () => {
    const saved = path.join(workDir, "Described.composer-project");
    const file = path.join(saved, "project.composer");
    await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
    });
    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const percent = (id, value) => ({ id, name: id, min: 0, max: 1, value, unit: "%" });
    const recipe = {
      name: "Wobbly Echo",
      knobs: [percent("wobble", 0.5), percent("repeats", 0.5), { ...percent("tone", 4000), min: 500, max: 8000, unit: "Hz" }],
      blocks: [
        { id: "slow", block: "lfo", rate: 0.7, shape: "drift" },
        { id: "wobbling", block: "multiply", a: "slow", b: { knob: "wobble", from: 0, to: 0.006 } },
        { id: "steady", block: "beats", in: 0.75 },
        { id: "time", block: "add", a: "steady", b: "wobbling" },
        { id: "echo", block: "read", line: "tape", seconds: "time" },
        { id: "dull", block: "lowpass", in: "echo", hz: { knob: "tone" } },
        { id: "back", block: "multiply", a: "dull", b: { knob: "repeats" } },
        { id: "fed", block: "add", a: "in", b: "back" },
        { id: "kept", block: "write", line: "tape", in: "fed" },
        { id: "grain", block: "noise" },
        { id: "dust", block: "multiply", a: "grain", b: 0.01 },
        { id: "wet", block: "add", a: "dull", b: "dust" },
        { id: "out", block: "add", a: "in", b: "wet" },
      ],
      output: "out",
      level: 1,
    };
    const [loop] = contents.project.tracks;
    const points = [[0, 1], [8, 0]].map(([beat, value]) => ({ id: `ap-${beat}`, beat, value }));
    const exportWith = async (usesNativeEngine, isOn) => {
      loop.inserts = isOn ? [{ id: "echo", type: "recipe", bypass: false, recipe, values: { repeats: 0.7 } }] : [];
      loop.automation = isOn
        ? [{ target: "recipe:tone:echo", enabled: true, interpolation: "linear", points }]
        : [];
      fs.writeFileSync(file, JSON.stringify(contents));
      return openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.open(saved);
          return session.exportSong(`described-${usesNativeEngine}-${isOn}.wav`);
        },
        { usesNativeEngine },
      );
    };
    const plain = await exportWith(true, false);
    const native = await exportWith(true, true);
    const browser = await exportWith(false, true);

    assert.ok(native.seconds > plain.seconds + 0.5, "The echoes are cut off");
    assert.equal(native.seconds, browser.seconds);
    native.channels.forEach((channel, index) => {
      const change = largestDifference(channel.slice(0, plain.channels[index].length), plain.channels[index]);
      assert.ok(change > 0.1, `Side ${index} changed by only ${change}`);
      // Its noise fades in and out with the song, in blocks of another size in each engine.
      for (const [from, to] of [[0.1, SONG_SECONDS], [SONG_SECONDS + 0.1, native.seconds]]) {
        const [one, other] = [channel, browser.channels[index]].map((side) =>
          side.slice(from * native.sampleRate, to * native.sampleRate),
        );
        const difference = largestDifference(one, other);
        assert.ok(difference < INAUDIBLE, `The engines differ by ${difference} on side ${index}`);
      }
    });
  });

  test("a clip's volume changes that clip alone, the same in both engines", async () => {
    const saved = path.join(workDir, "Clip volume.composer-project");
    const { plain, browser, project } = await openSession(
      async (session) => {
        await session.importSong();
        const plain = await session.exportSong("clip-as-imported.wav");
        await session.turnUpLoopClip();
        const project = await session.saveAs(saved);
        return { plain, project, browser: await session.exportSong("clip-turned-up.wav") };
      },
      { usesNativeEngine: false },
    );
    const native = await openSession(async (session) => {
      assert.ok(await session.usesNativeEngine(), "The native engine is off");
      await session.open(saved);
      return session.exportSong("clip-turned-up-native.wav");
    });

    assertLevel(project.tracks[0].clips[0].gain, 10 ** (6 / 20), "The saved clip");
    browser.channels.forEach((channel, index) => {
      const loopEnd = NOTES[0] * browser.sampleRate;
      const before = plain.channels[index];
      assertLevel(
        peak(channel.slice(0, loopEnd)),
        peak(before.slice(0, loopEnd)) * 10 ** (6 / 20),
        `Side ${index} of the loop`,
      );
      const pianoChange = largestDifference(channel.slice(loopEnd), before.slice(loopEnd));
      assert.ok(pianoChange < INAUDIBLE, `The piano changed by ${pianoChange}`);
      const engineDifference = largestDifference(channel, native.channels[index]);
      assert.ok(engineDifference < INAUDIBLE, `The engines differ by ${engineDifference}`);
    });
  });

  test("a group gets quieter and the whole song fades out, the same in both engines", async () => {
    const saved = path.join(workDir, "Fade out.composer-project");
    const file = path.join(saved, "project.composer");
    const plain = await openSession(async (session) => {
      await session.importSong();
      await session.groupAllTracks();
      const plain = await session.exportSong("before-fade-out.wav");
      await session.fadeOutSong();
      await session.saveAs(saved);
      return plain;
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const points = [[0, 1], [8, 0.5]].map(([beat, value]) => ({ id: `ap-${beat}`, beat, value }));
    contents.project.groups[0].automation = [
      { target: "track.volume", enabled: true, interpolation: "linear", points },
    ];
    fs.writeFileSync(file, JSON.stringify(contents));

    const exportWith = (usesNativeEngine) =>
      openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.open(saved);
          return session.exportSong(`faded-out-${usesNativeEngine}.wav`);
        },
        { usesNativeEngine },
      );

    // The group's curve ends after four seconds. The last of the song's four bars fades out.
    const levelAt = (seconds) =>
      Math.max(0.5, 1 - seconds / 8) * Math.min(1, Math.max(0, (SONG_SECONDS - seconds) / 2));
    for (const usesNativeEngine of [false, true]) {
      const faded = await exportWith(usesNativeEngine);
      faded.channels.forEach((channel, index) => {
        const expected = plain.channels[index].map(
          (sample, frame) => sample * levelAt(frame / plain.sampleRate),
        );
        const difference = largestDifference(channel, expected);
        assert.ok(difference < INAUDIBLE, `Channel ${index} differs by ${difference}`);
      });
    }
  });

  test("the user's own sounds play from drum pads and keys, the same in both engines", async () => {
    const saved = path.join(workDir, "Samples.composer-project");
    const { plain, browser, project } = await openSession(
      async (session) => {
        await session.importSong();
        const plain = await session.exportSong("before-samples.wav");
        await session.moveLoopToPads();
        await session.loadSample("Keys", TONE_FILE);
        const project = await session.saveAs(saved);
        return { plain, project, browser: await session.exportSong("samples.wav") };
      },
      { usesNativeEngine: false },
    );
    const native = await openSession(async (session) => {
      assert.ok(await session.usesNativeEngine(), "The native engine is off");
      await session.open(saved);
      return session.exportSong("samples-native.wav");
    });

    const samples = project.tracks.map((track) => track.samples.map(({ pitch }) => pitch));
    assert.deepEqual(samples, [[36, 37, 38, 39, 40, 41, 42, 43], [60]]);

    const loopEnd = NOTES[0] * browser.sampleRate;
    const starts = (channel) => findStarts(channel.slice(0, loopEnd), browser.sampleRate);
    assertStarts(starts(browser.channels[0]), LEFT_HITS, HIT_TOLERANCE_SECONDS, "Left hits");
    assertStarts(starts(browser.channels[1]), RIGHT_HITS, HIT_TOLERANCE_SECONDS, "Right hits");

    // The notes are an octave above the recording.
    const note = browser.channels[0].slice(loopEnd, loopEnd + 0.2 * browser.sampleRate);
    const rises = note.filter((sample, frame) => frame > 0 && note[frame - 1] < 0 && sample >= 0);
    assert.ok(Math.abs(rises.length / 0.2 - 523.25) < 10, `The note is ${rises.length / 0.2} Hz`);

    assert.equal(native.seconds, plain.seconds);
    native.channels.forEach((channel, index) => {
      const difference = largestDifference(channel, browser.channels[index]);
      assert.ok(difference < INAUDIBLE, `Channel ${index} differs by ${difference}`);
    });
  });

  for (const usesNativeEngine of [false, true]) {
    const engine = usesNativeEngine ? "native" : "browser's";
    test(`a recording made with the ${engine} engine starts with the song`, async () => {
      const saved = path.join(workDir, `Recording ${usesNativeEngine}.composer-project`);
      const project = await openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.importSong();
          await session.recordOneBar("Loop");
          return session.saveAs(saved);
        },
        { usesNativeEngine },
      );

      const clip = project.tracks[0].clips.find(({ name }) => name.startsWith("Recording "));
      assert.equal(clip.startBeat, 0);
      // Without the bar to get ready. The position is shown a little before it is heard, and how soon
      // the recording stops after that depends on the computer.
      assert.ok(
        clip.durationBeats > 3 && clip.durationBeats < 7,
        `The recording lasts ${clip.durationBeats} beats`,
      );
      const { channels } = decodeWav(fs.readFileSync(path.join(saved, clip.assetPath)));
      assert.ok(peak(channels[0]) > 0.1, "The recording is silent");
    });
  }

  test("a hit moved inside a recording is exported where it was moved to", async () => {
    const saved = path.join(workDir, "Timing.composer-project");
    const file = path.join(saved, "project.composer");

    await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
    });

    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const hits = [...LEFT_HITS, ...RIGHT_HITS]
      .sort((a, b) => a - b)
      .filter((at) => at > 0)
      .map((at) => ({ at, to: at === 2 ? 1.9 : at }));
    contents.project.tracks[0].clips[0].timing = { fileSeconds: 4, tightened: 0, hits };
    fs.writeFileSync(file, JSON.stringify(contents));

    const song = await openSession(async (session) => {
      await session.open(saved);
      return session.exportSong("timing.wav");
    });

    const [left, right] = song.channels.map((channel) =>
      channel.slice(0, NOTES[0] * song.sampleRate),
    );
    assertStarts(findStarts(left, song.sampleRate), [0, 1, 1.9, 3], HIT_TOLERANCE_SECONDS, "Left hits");
    assertStarts(findStarts(right, song.sampleRate), RIGHT_HITS, HIT_TOLERANCE_SECONDS, "Right hits");
    assertLevel(peak(left), HIT_LEVEL * TRACK_LEVEL, "The left side of the loop");
  });

  test("two clips that overlap on a track crossfade", async () => {
    const saved = path.join(workDir, "Crossfade.composer-project");
    const file = path.join(saved, "project.composer");

    const whole = await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
      return session.exportSong("whole.wav");
    });

    // The loop in two parts that share a beat, which should add up to the loop again.
    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [track] = contents.project.tracks;
    const [clip] = track.clips;
    track.clips = [
      { ...clip, durationBeats: 4.5 },
      { ...clip, id: "second-part", startBeat: 3.5, sourceOffsetBeats: 3.5, durationBeats: 4.5 },
    ];
    fs.writeFileSync(file, JSON.stringify(contents));

    const joined = await openSession(async (session) => {
      await session.open(saved);
      return session.exportSong("joined.wav");
    });

    whole.channels.forEach((channel, index) => {
      assert.ok(peak(channel) > 0.1, `Channel ${index} is silent`);
      const difference = largestDifference(channel, joined.channels[index]);
      assert.ok(difference < INAUDIBLE, `Channel ${index} changed by ${difference} at the crossfade`);
    });
  });

  test("a clip plays the part that was chosen of another take, the same in both engines", async () => {
    const saved = path.join(workDir, "Takes.composer-project");
    const file = path.join(saved, "project.composer");

    const plain = await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(saved);
      return session.exportSong("one-take.wav");
    });

    // The second take is the same loop, half as loud. The cuts are between two hits.
    const [from, to] = [0.9, 2.4];
    const contents = JSON.parse(fs.readFileSync(file, "utf8"));
    const [clip] = contents.project.tracks[0].clips;
    fs.copyFileSync(path.join(saved, clip.assetPath), path.join(saved, "assets", "take-2.wav"));
    clip.take = { number: 1, gain: 1, shiftBeats: 0 };
    clip.otherTakes = [{ number: 2, gain: 0.5, shiftBeats: 0, assetPath: "assets/take-2.wav" }];
    clip.takeParts = [{ number: 2, startBeat: from * 2, endBeat: to * 2 }];
    fs.writeFileSync(file, JSON.stringify(contents));

    const songs = await Promise.all(
      [true, false].map((usesNativeEngine) =>
        openSession(
          async (session) => {
            assert.equal(await session.usesNativeEngine(), usesNativeEngine);
            await session.open(saved);
            return session.exportSong(`takes-${usesNativeEngine}.wav`);
          },
          { usesNativeEngine },
        ),
      ),
    );

    for (const song of songs) {
      assert.equal(song.sampleRate, plain.sampleRate);
      assert.deepEqual(
        song.channels.map(({ length }) => length),
        plain.channels.map(({ length }) => length),
      );
      song.channels.forEach((channel, index) => {
        const expected = plain.channels[index].map((sample, frame) => {
          const seconds = frame / plain.sampleRate;
          return seconds >= from && seconds < to ? sample / 2 : sample;
        });
        const difference = largestDifference(channel, expected);
        assert.ok(difference < INAUDIBLE, `Channel ${index} differs by ${difference}`);
      });
    }
  });

  test("a section that is dragged to the start takes the music of every track along", async () => {
    const song = await openSession(async (session) => {
      await session.importSong();
      // Bars 3 and 4, where the piano plays.
      await session.addSection(3);
      await session.addSection(5);
      await session.dragSection("Section 1", 1);
      return session.exportSong("moved-section.wav");
    });

    assert.equal(song.seconds, SONG_SECONDS);
    const [left] = song.channels;
    const middle = NOTES[0] * song.sampleRate;
    const notes = NOTES.map((note) => note - NOTES[0]);
    assertStarts(findStarts(left.slice(0, middle), song.sampleRate), notes, NOTE_TOLERANCE_SECONDS, "Piano notes");
    assertLevel(peak(left.slice(middle)), HIT_LEVEL * TRACK_LEVEL, "The loop after the piano");
  });

  test("two songs in two windows are saved, played and exported apart", async () => {
    const folders = ["First", "Second"].map((name) => path.join(workDir, name));
    const [first, second] = await openSession(async (session) => {
      await session.importSong();
      await session.saveAs(folders[0]);
      const other = await session.openWindow();
      await other.importSong();
      await other.saveAs(folders[1]);

      await session.setTempo(120, 100);
      await other.setTempo(120, 150);
      await session.waitForAutosave(folders[0], 100);
      await other.waitForAutosave(folders[1], 150);
      return [await session.exportSong("first.wav"), await other.exportSong("second.wav")];
    });

    // Both songs last 16 beats.
    assert.equal(first.seconds, (16 * 60) / 100);
    assert.equal(second.seconds, (16 * 60) / 150);
  });

  test("a song survives import, edit, play, save, reopen and export", async () => {
    const saved = path.join(workDir, "Demo.composer-project");
    const moved = path.join(workDir, "moved", "Demo.composer-project");
    const savedAgain = path.join(workDir, "again", "Demo.composer-project");

    const before = await openSession(async (session) => {
      await session.importSong();
      await session.reverseLoop();
      await session.panHardRight("Keys");
      await session.addDevice("Keys", "Delay");
      await session.drawCurve("Delay: Amount", [[0.05, 0.9], [0.1, 0.5]]);
      await session.groupAllTracks();
      await session.addDevice("Group 1", "Filter");
      await session.addSharedDelay("Group 1");
      await session.addDevice("Master", "Filter");
      await session.setTempo(120, 100);
      await session.muteAndUndo();
      await session.playToBarThree();
      const project = await session.saveAs(saved);
      return { project, song: await session.exportSong("before.wav") };
    });

    const [loop, keys] = before.project.tracks;
    assert.equal(before.project.name, "Demo");
    assert.equal(before.project.tempo, 100);
    assert.equal(loop.mute, false);
    assert.notEqual(loop.clips[0].reversedFromBeats, undefined);
    assert.equal(keys.pan, 1);
    assert.deepEqual(keys.inserts.map(({ type }) => type), ["delay"]);
    const [curve] = keys.automation;
    assert.equal(curve.target, `insert:delay:wet:${keys.inserts[0].id}`);
    assert.equal(curve.points.length, 2);
    assert.ok(curve.points[1].value > curve.points[0].value);
    const [group] = before.project.groups;
    assert.deepEqual([loop.groupId, keys.groupId], [group.id, group.id]);
    assert.deepEqual(group.inserts.map(({ type }) => type), ["filter"]);
    const [sharedDelay] = before.project.sharedEffects;
    assert.deepEqual(group.sends, { [sharedDelay.id]: 1 });
    assert.deepEqual(before.project.masterInserts.map(({ type }) => type), ["filter"]);
    assert.equal(keys.clips[0].notes.length, NOTES.length);

    // Moving the folder proves that the project carries its own audio.
    fs.mkdirSync(path.dirname(moved));
    fs.renameSync(saved, moved);

    const reopened = await openSession(async (session) => {
      await session.open(moved);
      const project = await session.saveAs(savedAgain);
      return { project, song: await session.exportSong("after.wav") };
    });

    assert.deepEqual(reopened.project, before.project);
    assert.equal(reopened.song.seconds, before.song.seconds);
    before.song.channels.forEach((channel, index) => {
      assert.ok(peak(channel) > 0.1, `Channel ${index} of the first export is silent`);
      const difference = largestDifference(channel, reopened.song.channels[index]);
      assert.ok(difference < INAUDIBLE, `Channel ${index} changed by ${difference} after reopening`);
    });
  });

  for (const usesNativeEngine of [false, true]) {
    const engine = usesNativeEngine ? "native engine" : "browser";
    test(`joining clips and bouncing a track keep the song's sound in the ${engine}`, async () => {
      const saved = path.join(workDir, `Joined ${engine}.composer-project`);
      const { before, joined, bounced, project } = await openSession(
        async (session) => {
          assert.equal(await session.usesNativeEngine(), usesNativeEngine);
          await session.importSong();
          await session.addLouderLoop();
          await session.addDevice("Keys", "Distortion");
          await session.panHardRight("Keys");
          const before = await session.exportSong(`before ${engine}.wav`);
          await session.joinLoops();
          const joined = await session.exportSong(`joined ${engine}.wav`);
          await session.bounce("Keys");
          const bounced = await session.exportSong(`bounced ${engine}.wav`);
          return { before, joined, bounced, project: await session.saveAs(saved) };
        },
        { usesNativeEngine },
      );

      const [loop, keys, audio] = project.tracks;
      assert.equal(loop.clips.length, 1);
      assert.equal(loop.clips[0].durationBeats, 16);
      assert.deepEqual([keys.mute, audio.mute, audio.kind, audio.pan], [true, false, "audio", 1]);
      assert.ok(audio.inserts.length === 0 && keys.inserts.length === 1);

      for (const [what, song] of Object.entries({ joined, bounced })) {
        const lengths = ({ channels }) => channels.map(({ length }) => length);
        assert.deepEqual(lengths(song), lengths(before), `The length changed once ${what}`);
        before.channels.forEach((channel, side) => {
          assert.ok(peak(channel) > 0.1, `Channel ${side} is silent`);
          const difference = largestDifference(channel, song.channels[side]);
          assert.ok(difference < INAUDIBLE, `Side ${side} is off by ${difference} once ${what}`);
        });
      }
    });
  }
});
