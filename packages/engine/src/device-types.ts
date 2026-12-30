import { EFFECT_TYPES } from "@composer/effects/effect-voices";

/** Composer's own devices that the engine has, in the order of their numbers in `device-sound.h`. */
export const ENGINE_DEVICE_TYPES = [
  ...EFFECT_TYPES,
  "eq",
  "filter",
  "delay",
  "compressor",
  "reverb",
] as const;

/** Comes after them. */
export const ENGINE_PLUGIN_TYPE = ENGINE_DEVICE_TYPES.length;

export type EngineDeviceType = (typeof ENGINE_DEVICE_TYPES)[number];
