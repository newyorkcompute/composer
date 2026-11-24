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
 */
export async function bootstrapProjectSession(
  api: ProjectSessionBootstrapApi,
): Promise<ProjectSessionBootstrap> {
  const session = await api.getGeneration();
  const opened = await api.loadRecovery();
  if (opened) {
    return { kind: "recovered", session, opened };
  }
  return { kind: "empty", session };
}