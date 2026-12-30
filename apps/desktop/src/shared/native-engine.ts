import type { EnginePlugin } from "@composer/engine";

export interface NativeEngineSetting {
  /** Whether this computer has the engine. Only macOS does so far. */
  isAvailable: boolean;
  isEnabled: boolean;
}

/** An instrument or an effect on this computer that the native engine can host. */
export interface InstalledPlugin extends EnginePlugin {
  /** What songs know it by. */
  name: string;
}

/** A sound for a plugin, from a file of its maker or the user. */
export interface PluginPreset {
  /** As songs keep it. */
  state: string;
  author: string;
  /** What its author says about it, such as what the modulation wheel does. */
  description: string;
  /** Its macro knobs, by what their author made them do. Serum gives its settings the same names. */
  macros: string[];
}
