/** Connected microphones or speakers, without Chromium's extra entry for the system default. */
export async function listAudioDevices(
  kind: "audioinput" | "audiooutput",
): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((device) => device.kind === kind && device.deviceId !== "default");
}

/** Calls back whenever something is plugged in or unplugged. */
export function onAudioDevicesChange(listener: () => void): () => void {
  navigator.mediaDevices.addEventListener("devicechange", listener);
  return () => navigator.mediaDevices.removeEventListener("devicechange", listener);
}
