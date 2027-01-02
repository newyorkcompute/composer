import { listAudioDevices, onAudioDevicesChange } from "./audio-devices";
import { audioEngine } from "./audio-engine";

const STORAGE_KEY = "composer.soundOutputId";

/** Where Settings say that sound comes out. Null means the system default. */
export function getSoundOutputId(): string | null {
  return localStorage.getItem(STORAGE_KEY);
}

export function setSoundOutputId(deviceId: string | null): void {
  if (deviceId === null) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, deviceId);
  void applySoundOutput();
}

/** Whether sound travels through the air to headphones or speakers, which takes a while. */
export async function isSoundOutputWireless(): Promise<boolean> {
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const outputs = devices.filter(({ kind }) => kind === "audiooutput");
  const chosenId = getSoundOutputId();
  const output =
    outputs.find(({ deviceId }) => deviceId === chosenId) ??
    outputs.find(({ deviceId }) => deviceId === "default");
  // Chromium adds how a device is connected.
  return output?.label.endsWith("(Bluetooth)") ?? false;
}

/** Play through the chosen output whenever it is connected, and the system default otherwise. */
export function followSoundOutput(): void {
  if (getSoundOutputId()) void applySoundOutput();
  onAudioDevicesChange(() => void applySoundOutput());
}

async function applySoundOutput(): Promise<void> {
  const outputs = await listAudioDevices("audiooutput").catch(() => []);
  const chosenId = getSoundOutputId();
  audioEngine.setOutput(outputs.find(({ deviceId }) => deviceId === chosenId) ?? null);
}
