export interface NativeEngineSetting {
  /** Whether this computer has the engine. Only macOS does so far. */
  isAvailable: boolean;
  isEnabled: boolean;
}

/** An instrument on this computer that the native engine can host. */
export interface InstalledPlugin {
  /** What songs know it by. */
  name: string;
  path: string;
}
