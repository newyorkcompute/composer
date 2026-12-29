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
