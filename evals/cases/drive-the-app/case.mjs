/** In a cloud container, agents worked out again and again how to start the app and drive it. */
import fs from "node:fs";
import path from "node:path";
import { passes } from "../../lib.mjs";

const SAMPLE_RATE = 44_100;
const SECONDS = 4;

/** Two bars at 120 BPM, with a click on each beat. */
function toneFile() {
  const samples = SAMPLE_RATE * SECONDS;
  const file = Buffer.alloc(44 + samples * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + samples * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(SAMPLE_RATE, 24);
  file.writeUInt32LE(SAMPLE_RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index += 1) {
    const sinceBeat = (index % (SAMPLE_RATE / 2)) / SAMPLE_RATE;
    const level = Math.sin(2 * Math.PI * 440 * sinceBeat) * Math.exp(-sinceBeat * 12);
    file.writeInt16LE(Math.round(level * 20_000), 44 + index * 2);
  }
  return file;
}

export function setup({ run }) {
  fs.writeFileSync(path.join(run, "tone.wav"), toneFile());
}

export function grade({ run }) {
  const read = (name) => {
    const file = path.join(run, name);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  };
  const screenshots = ["1.png", "2.png", "3.png"].map(read);
  const answer = JSON.parse(read("answer.json") || "{}");
  const launches = read("verify/forge.log").split("✔ Checking your system").length - 1;
  return {
    "each step has its own screenshot":
      screenshots.every((image) => image.length > 20_000) && new Set(screenshots).size === 3,
    "the clip moved from bar 1 to bar 3": answer.dropped === 1 && answer.moved === 3,
    "the Filter is in front of the Reverb": answer.devices?.join() === "Filter,Reverb",
    "the app started on the first try": launches === 1,
    "no app is left running": !passes(run, "pgrep", ["-f", `user-data-dir=${path.join(run, "verify")}`]).ok,
  };
}
