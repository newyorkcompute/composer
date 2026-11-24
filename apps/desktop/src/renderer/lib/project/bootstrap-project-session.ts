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
  const session = await api.getGeneration();
  // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- recovery depends on generation being resolved first (ordering contract)
  const opened = await api.loadRecovery();
  if (opened) {
    return { kind: "recovered", session, opened };
  }
  return { kind: "empty", session };
}