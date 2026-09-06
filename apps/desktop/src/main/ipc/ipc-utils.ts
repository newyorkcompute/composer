import type { EditHistoryState, ProjectDirtyState } from "../../shared/ipc";
import type { ConfirmDiscardOptions } from "../../shared/ipc";
import {
  MAX_PREVIEW_MANIFEST_ENTRIES,
  type SyncPreviewManifestInput,
} from "../../shared/preview-manifest";
import { assertRelativeAssetPath } from "../project-asset-write";

export function toUint8Array(data: unknown): Uint8Array | null {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return null;
}

export function parseImportContext(context: unknown): number {
  if (
    typeof context !== "object" ||
    context === null ||
    typeof (context as { projectGeneration?: unknown }).projectGeneration !==
      "number" ||
    !Number.isInteger(
      (context as { projectGeneration: number }).projectGeneration,
    )
  ) {
    throw new Error("Invalid import context.");
  }
  return (context as { projectGeneration: number }).projectGeneration;
}

export function parseEditHistoryState(input: unknown): EditHistoryState {
  if (
    typeof input !== "object" ||
    input === null ||
    typeof (input as { canUndo?: unknown }).canUndo !== "boolean" ||
    typeof (input as { canRedo?: unknown }).canRedo !== "boolean"
  ) {
    throw new Error("Invalid edit history state.");
  }
  return {
    canUndo: (input as EditHistoryState).canUndo,
    canRedo: (input as EditHistoryState).canRedo,
  };
}

export function parseProjectDirtyState(input: unknown): ProjectDirtyState {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invalid dirty state.");
  }
  const candidate = input as Partial<ProjectDirtyState>;
  if (
    typeof candidate.contentDirty !== "boolean" ||
    typeof candidate.previewActive !== "boolean" ||
    typeof candidate.projectGeneration !== "number" ||
    !Number.isInteger(candidate.projectGeneration) ||
    candidate.projectGeneration < 1 ||
    typeof candidate.sequence !== "number" ||
    !Number.isInteger(candidate.sequence) ||
    candidate.sequence < 1
  ) {
    throw new Error("Invalid dirty state.");
  }
  return {
    contentDirty: candidate.contentDirty,
    previewActive: candidate.previewActive,
    projectGeneration: candidate.projectGeneration,
    sequence: candidate.sequence,
  };
}

export function parseConfirmDiscardOptions(
  input: unknown,
): ConfirmDiscardOptions {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invalid discard confirmation options.");
  }
  const candidate = input as Partial<ConfirmDiscardOptions>;
  if (
    typeof candidate.hasUnsavedContent !== "boolean" ||
    typeof candidate.hasActivePreview !== "boolean"
  ) {
    throw new Error("Invalid discard confirmation options.");
  }
  if (
    candidate.projectGeneration !== undefined &&
    (typeof candidate.projectGeneration !== "number" ||
      !Number.isInteger(candidate.projectGeneration) ||
      candidate.projectGeneration < 1)
  ) {
    throw new Error("Invalid discard confirmation options.");
  }
  return {
    hasUnsavedContent: candidate.hasUnsavedContent,
    hasActivePreview: candidate.hasActivePreview,
    projectGeneration: candidate.projectGeneration,
  };
}

export function parseSyncPreviewManifestInput(
  input: unknown,
): SyncPreviewManifestInput {
  if (typeof input !== "object" || input === null) {
    throw new Error("Invalid preview manifest.");
  }
  const candidate = input as Partial<SyncPreviewManifestInput>;
  if (
    typeof candidate.projectGeneration !== "number" ||
    !Number.isInteger(candidate.projectGeneration) ||
    candidate.projectGeneration < 1 ||
    !Array.isArray(candidate.assets)
  ) {
    throw new Error("Invalid preview manifest.");
  }
  if (
    candidate.projectId !== undefined &&
    (typeof candidate.projectId !== "string" ||
      candidate.projectId.length > 128)
  ) {
    throw new Error("Invalid preview manifest.");
  }
  if (candidate.assets.length > MAX_PREVIEW_MANIFEST_ENTRIES) {
    throw new Error("Invalid preview manifest.");
  }

  const assets: string[] = [];
  const seen = new Set<string>();
  for (const entry of candidate.assets) {
    if (typeof entry !== "string" || entry.length > 512) {
      throw new Error("Invalid preview manifest.");
    }
    const normalized = assertRelativeAssetPath(entry);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    assets.push(normalized);
  }

  return {
    projectId: candidate.projectId,
    projectGeneration: candidate.projectGeneration,
    assets,
  };
}
