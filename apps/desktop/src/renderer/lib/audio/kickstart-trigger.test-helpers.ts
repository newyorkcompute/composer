import { deflateSync } from "node:zlib";

const text = (letters: string) => [...new TextEncoder().encode(letters)];
export const TAIL = Array.from({ length: 60 }, (_, index) => index);

/** As Kickstart 2 saves itself, with some of its values. */
export function kickstartState(trigger: number, { name = "speedType", controls = [] as number[] } = {}): string {
  const values = [
    ...text("mix\0value\0"), 1, 9, 4, 0, 0, 0, 0, 0, 0, 240, 63,
    ...text(`${name}\0value\0`), 1, 5, 1, trigger, 0, 0, 0,
    ...text("usedWave\0value\0"), 1, 5, 1, 3, 0, 0, 0,
  ];
  const sound = [...text("#zip#\0"), ...deflateSync(Uint8Array.from(values)), ...TAIL];
  return btoa(String.fromCharCode(sound.length & 255, sound.length >> 8, 0, 0, ...sound, ...controls));
}
