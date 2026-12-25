import { EFFECT_TYPES } from "@composer/effects/effect-voices";

/** The devices that the engine has, in the order of their numbers in `device-sound.h`. */
export const ENGINE_DEVICE_TYPES = [
  ...EFFECT_TYPES,
  "eq",
  "filter",
  "delay",
  "compressor",
  "reverb",
] as const;

export type EngineDeviceType = (typeof ENGINE_DEVICE_TYPES)[number];
