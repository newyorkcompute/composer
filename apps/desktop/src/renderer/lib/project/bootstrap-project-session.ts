import type { OpenProjectResult, ProjectSessionResult } from "@composer/desktop/shared/ipc";

export type ProjectSessionBootstrap =
  | {
      kind: "empty";
      session: ProjectSessionResult;
    }
  | {
      kind: "recovered";
      session: ProjectSessionResult;
      opened: OpenProjectResult;
    };

export interface ProjectSessionBootstrapApi {
  getGeneration(): Promise<ProjectSessionResult>;
  loadRecovery(): Promise<OpenProjectResult | null>;
}

/**
 * Startup bootstrap is process-wide: React Strict Mode remounts the provider
 * effect, and `getGeneration` / recovery prompts are one-shot on the main side.
 * Share one in-flight (or settled) promise per API identity so remounts reuse
 * the same session instead of prompting twice or dropping the bootstrap notice.
 */
let sharedBootstrap: Promise<ProjectSessionBootstrap> | null = null;
let sharedBootstrapApi: ProjectSessionBootstrapApi | null = null;

/**
 * Resolve the initial editor session in one ordered step so generation,
 * preview cleanup notices, and optional recovery do not race on startup.
 *
 * `loadRecovery` is intentionally awaited only after `getGeneration` completes:
 * recovery bumps project generation and loads committed content; running these IPC
 * calls in parallel previously let the renderer paint and apply a stale generation.
 */
export async function bootstrapProjectSession(
  api: ProjectSessionBootstrapApi,
): Promise<ProjectSessionBootstrap> {
  if (sharedBootstrap && sharedBootstrapApi === api) {
    return sharedBootstrap;
  }
  sharedBootstrapApi = api;
  sharedBootstrap = runBootstrap(api);
  return sharedBootstrap;
}

async function runBootstrap(
  api: ProjectSessionBootstrapApi,
): Promise<ProjectSessionBootstrap> {
  const session = await api.getGeneration();
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- recovery depends on generation being resolved first (ordering contract)
  const opened = await api.loadRecovery();
  if (opened) {
    return { kind: "recovered", session, opened };
  }
  return { kind: "empty", session };
}

/** Clears the shared startup bootstrap cache. Test-only. */
export function resetBootstrapProjectSessionForTests(): void {
  sharedBootstrap = null;
  sharedBootstrapApi = null;
}
