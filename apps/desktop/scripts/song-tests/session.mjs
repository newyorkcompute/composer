import fs from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";

import { withComposer } from "../composer-app/app.mjs";
import { dropFile, dropFileOn, find, pointAt, press } from "../composer-app/controls.mjs";
import { findFreePort, nativeControls } from "../composer-app/main-process.mjs";
import { KEYS_FILE, LOOP_FILE } from "./song.mjs";
import { decodeWav } from "./wav.mjs";

/** Rendering a few seconds of song can take a while on a busy CI machine. */
const EXPORT_TIMEOUT_MS = 30_000;

const PLAY_TIMEOUT_MS = 20_000;
const SAVE_TIMEOUT_MS = 10_000;

/** How long a new project is. */
const PROJECT_BARS = 32;

const LOOP_CLIP = '[aria-label^="Loop on Loop"]';

/** Composer moves a finished file into place, so it is complete once it exists. */
async function readWhenWritten(file) {
  const deadline = Date.now() + SAVE_TIMEOUT_MS;
  while (!fs.existsSync(file)) {
    if (Date.now() > deadline) throw new Error(`Composer did not save ${file}.`);
    await setTimeout(50);
  }
  return fs.readFileSync(file, "utf8");
}

/** Reads any audio file that Chromium can play, in the same shape as decodeWav. */
async function decodeInBrowser(page, bytes) {
  const { channels, ...song } = await page.evaluate(async (base64) => {
    const file = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const audio = await new OfflineAudioContext(2, 1, 44_100).decodeAudioData(file.buffer);
    return {
      sampleRate: audio.sampleRate,
      seconds: audio.duration,
      channels: Array.from({ length: audio.numberOfChannels }, (_, channel) =>
        Array.from(audio.getChannelData(channel)),
      ),
    };
  }, bytes.toString("base64"));
  return { ...song, channels: channels.map((channel) => Float32Array.from(channel)) };
}

/** Where a bar starts among the sections. */
async function pointOfBar(page, bar) {
  const lane = await page.waitForSelector(find("group", "Song sections"));
  // Naming a long section scrolls to the middle of it.
  await page.$eval(".editor-timeline-scroll", (element) => element.scrollTo({ left: 0 }));
  const { x, y, width, height } = await lane.boundingBox();
  return { x: x + ((bar - 1) * width) / PROJECT_BARS + 2, y: y + height / 2 };
}

/** So that an earlier export's notice isn't taken for the next one's. */
async function closeNotice(page) {
  const close = await page.$(find("button", "Close notification"));
  if (!close) return;
  await close.click();
  await page.waitForSelector('[data-slot="toast"]', { hidden: true });
}

/**
 * Runs `use` with the app open and the steps of making a song. Files land in `workDir`.
 * Without `usesNativeEngine`, the app has the setting that it starts with for everyone.
 */
export async function withSongSession({ executable, workDir, usesNativeEngine }, use) {
  const port = await findFreePort();
  const native = nativeControls(port);

  const stepsIn = (page) => ({
    async importSong() {
      await dropFile(page, LOOP_FILE, "start");
      await page.waitForSelector(find("group", "Loop track"));
      await dropFile(page, KEYS_FILE, "start");
      await page.waitForSelector(find("group", "Keys track"));
    },

    async panHardRight(track) {
      const knob = await page.waitForSelector(find("slider", `${track} pan`));
      await knob.press("End");
    },

    /** Starts a section at a bar. It ends where the section it cuts did, or the project. */
    async addSection(bar) {
      const { x, y } = await pointOfBar(page, bar);
      await page.mouse.click(x, y, { button: "right" });
      await pointAt(page, find("menuitem", "Add section here"));
      const name = await page.waitForSelector(find("textbox", "Section name"));
      await name.press("Enter");
    },

    async dragSection(name, toBar) {
      const target = await pointOfBar(page, toBar);
      // Styles set the name in capitals, for screen readers too.
      const chip = await page.waitForSelector(find("button", name.toUpperCase()));
      const { x, y, width, height } = await chip.boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x, target.y, { steps: 5 });
      await page.mouse.up();
    },

    async reverseLoop() {
      await pointAt(page, LOOP_CLIP, { button: "right" });
      await pointAt(page, find("menuitem", "Reverse"));
    },

    /** Gives every hit of the loop a drum pad, and leaves only the pads. */
    async moveLoopToPads() {
      await pointAt(page, LOOP_CLIP, { button: "right" });
      await pointAt(page, find("menuitem", "Play on drum pads"));
      await page.waitForSelector(find("group", "Loop pads track"));
      await pointAt(page, find("group", "Loop track"), { button: "right" });
      await pointAt(page, find("menuitem", "Delete track"));
      await page.waitForSelector(find("group", "Loop track"), { hidden: true });
    },

    /** Plays a track's notes with a sound file. */
    async loadSample(track, file) {
      await dropFileOn(page, find("group", `${track} track`), file);
      await press(page, "button", `${track} FX 0 on`);
      await page.waitForSelector(find("button", `Hear ${path.parse(file.name).name}`));
    },

    /** Turns the loop's clip up as far as it goes, which is 6 dB. */
    async turnUpLoopClip() {
      await pointAt(page, LOOP_CLIP);
      await press(page, "button", "More in the audio editor");
      const volume = await page.waitForSelector(find("slider", "Clip volume"));
      await volume.press("End");
      await page.waitForSelector("::-p-text(+6.0 dB)");
    },

    /** Puts a copy of the loop after it, and turns the copy up as far as it goes. */
    async addLouderLoop() {
      await pointAt(page, LOOP_CLIP);
      await page.keyboard.down("Control");
      await page.keyboard.press("d");
      await page.keyboard.up("Control");
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 2,
        {},
        LOOP_CLIP,
      );
      await press(page, "button", "More in the audio editor");
      const volume = await page.waitForSelector(find("slider", "Clip volume"));
      await volume.press("End");
      await page.waitForSelector("::-p-text(+6.0 dB)");
    },

    async joinLoops() {
      const clips = await page.$$(LOOP_CLIP);
      await clips[0].click();
      await page.keyboard.down("Shift");
      await clips[1].click();
      await page.keyboard.up("Shift");
      await clips[1].click({ button: "right" });
      await pointAt(page, "::-p-text(Join clips)");
      await page.waitForFunction(
        (selector) => document.querySelectorAll(selector).length === 1,
        { timeout: EXPORT_TIMEOUT_MS },
        LOOP_CLIP,
      );
    },

    async bounce(track) {
      await pointAt(page, find("group", `${track} track`), { button: "right" });
      await pointAt(page, find("menuitem", "Bounce in place"));
      await page.waitForSelector(find("group", `${track} audio track`), {
        timeout: EXPORT_TIMEOUT_MS,
      });
    },

    async addDevice(track, device) {
      await press(page, "button", `${track} FX 0 on`);
      await press(page, "button", "Add device");
      await press(page, "menuitem", device);
      await page.waitForSelector(find("button", `Remove ${device}`));
    },

    /** Adds points to the curve of a device's setting. Places run from 0 to 1, from the top left. */
    async drawCurve(setting, points) {
      await press(page, "button", `Automate ${setting}`);
      const lane = await page.waitForSelector(".editor-automation-lane");
      const { width, height } = await lane.boundingBox();
      for (const [index, [x, y]] of points.entries()) {
        await lane.click({ count: 2, offset: { x: x * width, y: y * height } });
        await page.waitForFunction(
          (count) => document.querySelectorAll(".editor-automation-point").length === count,
          {},
          index + 1,
        );
      }
      await press(page, "button", `Automate ${setting}`);
    },

    async fadeOutSong() {
      await press(page, "button", "Master automation");
      await press(page, "button", "Fade out the song");
      await page.waitForSelector(find("group", "Master Volume automation lane"));
    },

    /** Puts every track in one group, called Group 1. */
    async groupAllTracks() {
      await press(page, "button", "Add track or import");
      await press(page, "menuitem", "Group tracks…");
      await page.waitForSelector(find("button", "Create group"));
      for (const checkbox of await page.$$("[role=dialog] [role=checkbox]")) {
        await checkbox.click();
      }
      await press(page, "button", "Create group");
      await page.waitForSelector(find("group", "Group 1 group"));
    },

    /** Adds a shared delay that takes all of a track or a group. */
    async addSharedDelay(from) {
      await press(page, "button", "Add track or import");
      await press(page, "menuitem", "Shared delay");
      const send = await page.waitForSelector(find("slider", from));
      await send.press("End");
    },

    async setTempo(from, to) {
      await press(page, "button", `Tempo ${from} BPM. Open project settings`);
      const tempo = await page.waitForSelector(find("spinbutton", "Tempo in BPM"));
      await tempo.click({ count: 3 });
      await tempo.type(String(to));
      await tempo.press("Enter");
      await page.keyboard.press("Escape");
      await page.waitForSelector(find("button", `Tempo ${to} BPM. Open project settings`));
    },

    /** Mutes the first track by mistake and takes it back. */
    async muteAndUndo() {
      await press(page, "button", "Mute track");
      await page.waitForSelector('[aria-label="Mute track"][aria-pressed="true"]');
      await press(page, "button", "Undo");
      await page.waitForSelector('[aria-label="Mute track"][aria-pressed="true"]', { hidden: true });
    },

    /** Plays from the start until both tracks, their group and the shared effect have sounded and the song, at 100 BPM, is in bar 3. */
    async playToBarThree() {
      await press(page, "button", "Play");
      await page.waitForFunction(
        () => {
          const meters = [...document.querySelectorAll(".editor-track-meter")];
          const position = document.querySelector(".editor-transport-readout-fixed");
          return (
            position.textContent >= "00:05" &&
            meters.length === 4 &&
            meters.every((meter) => Number(meter.style.getPropertyValue("--meter-peak-right")) > 0.1)
          );
        },
        { timeout: PLAY_TIMEOUT_MS },
      );
      await press(page, "button", "Stop");
      await page.waitForSelector(find("button", "Play"));
    },

    /** Records on a track from the start, after a bar to get ready, until the song, at 120 BPM, is in bar 2. */
    async recordOneBar(track) {
      await pointAt(page, find("group", `${track} track`));
      await press(page, "button", "Record");
      await page.waitForSelector('[aria-label="Record"][aria-pressed="true"]');
      await page.waitForFunction(
        () => document.querySelector(".editor-transport-readout-fixed").textContent >= "00:02",
        { timeout: PLAY_TIMEOUT_MS },
      );
      await press(page, "button", "Record");
      await page.waitForSelector('[aria-label^="Recording 1"]');
    },

    /** Saves a copy in a new folder and returns what was written. */
    async saveAs(directory) {
      await native.answerFileDialogs(directory);
      await native.chooseMenuItem("File", "Save As…");
      const file = path.join(directory, "project.composer");
      return JSON.parse(await readWhenWritten(file)).project;
    },

    /** Waits until Composer has saved the song by itself, with this tempo. */
    async waitForAutosave(directory, tempo) {
      const file = path.join(directory, "project.composer");
      const deadline = Date.now() + SAVE_TIMEOUT_MS;
      while (JSON.parse(fs.readFileSync(file, "utf8")).project.tempo !== tempo) {
        if (Date.now() > deadline) throw new Error("Composer did not autosave the song.");
        await setTimeout(50);
      }
    },

    async open(directory) {
      await native.answerFileDialogs(directory);
      await native.chooseMenuItem("File", "Open…");
      await page.waitForSelector(find("group", "Keys track"));
    },

    async usesNativeEngine() {
      const { isEnabled } = await page.evaluate(() => window.composer.nativeEngine.getSetting());
      return isEnabled;
    },

    /** Selects bars by drawing the cycle over them, from the start of one to the end of the other. */
    async selectBars(first, last) {
      const ruler = await page.waitForSelector(find("slider", "Timeline playhead position"));
      await page.$eval(".editor-timeline-scroll", (element) => element.scrollTo({ left: 0 }));
      const { x, y, width } = await ruler.boundingBox();
      const barWidth = width / PROJECT_BARS;
      await page.mouse.move(x + (first - 1) * barWidth + 2, y + 8);
      await page.mouse.down();
      await page.mouse.move(x + last * barWidth - 2, y + 8, { steps: 5 });
      await page.mouse.up();
    },

    /** Exports only the selected bars, such as "bars 2–3", as a WAV. */
    async exportBars(name, bars) {
      const file = path.join(workDir, name);
      await native.answerFileDialogs(file);
      await closeNotice(page);
      await press(page, "button", "Export");
      await pointAt(page, `::-p-text(Only ${bars})`);
      await pointAt(page, `::-p-text(${bars.replace("b", "B")} as WAV)`);
      await page.waitForSelector('[data-slot="toast"] ::-p-text(exported as WAV.)', {
        timeout: EXPORT_TIMEOUT_MS,
      });
      return decodeWav(fs.readFileSync(file));
    },

    /** Exports the song, and reads the file back as the format says. */
    async exportSong(name, format = "WAV") {
      const file = path.join(workDir, name);
      await native.answerFileDialogs(file);
      await closeNotice(page);
      await press(page, "button", "Export");
      await pointAt(page, `::-p-text(Song as ${format})`);
      await page.waitForSelector(`[data-slot="toast"] ::-p-text(Song exported as ${format}.)`, {
        timeout: EXPORT_TIMEOUT_MS,
      });
      const bytes = fs.readFileSync(file);
      return format === "WAV" ? decodeWav(bytes) : decodeInBrowser(page, bytes);
    },

    /** Opens a second window, with an empty song, and returns the steps for that one. */
    async openWindow() {
      await native.chooseMenuItem("File", "New Window");
      const target = await page.browser().waitForTarget((candidate) => candidate.url().endsWith("?assets=window-2"));
      const newPage = await target.page();
      await newPage.waitForSelector('[aria-label="Arrangement"]');
      return stepsIn(newPage);
    },
  });

  return withComposer((page) => use(stepsIn(page)), {
    executable,
    // The made-up microphone beeps about twice a second.
    extraArgs: [`--inspect=127.0.0.1:${port}`, "--use-fake-device-for-media-stream"],
    // Keeps Composer from making its folder in the real Music folder. Sessions run side by side,
    // so each has its own.
    seedProfile: (profile) => {
      const write = (name, setting) =>
        fs.writeFileSync(path.join(profile, name), JSON.stringify({ version: 1, ...setting }));
      write("projects-folder.json", { path: fs.mkdtempSync(path.join(workDir, "Projects-")) });
      if (usesNativeEngine !== undefined) write("native-engine.json", { enabled: usesNativeEngine });
    },
  });
}
