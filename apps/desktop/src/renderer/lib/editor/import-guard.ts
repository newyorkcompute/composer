export type ImportGuardSnapshot = {
  projectGeneration: number;
  importGeneration: number;
};

export function createImportGuard(): ImportGuardSnapshot {
  return { projectGeneration: 0, importGeneration: 0 };
}

export function bumpProjectGeneration(
  guard: ImportGuardSnapshot,
  nextProjectGeneration: number,
): ImportGuardSnapshot {
  return {
    projectGeneration: nextProjectGeneration,
    importGeneration: guard.importGeneration + 1,
  };
}

export function beginImportBatch(guard: ImportGuardSnapshot): {
  guard: ImportGuardSnapshot;
  token: ImportGuardSnapshot;
} {
  const next: ImportGuardSnapshot = {
    projectGeneration: guard.projectGeneration,
    importGeneration: guard.importGeneration + 1,
  };
  return { guard: next, token: next };
}

export function isImportStale(
  guard: ImportGuardSnapshot,
  token: ImportGuardSnapshot,
): boolean {
  return (
    token.projectGeneration !== guard.projectGeneration ||
    token.importGeneration !== guard.importGeneration
  );
}
