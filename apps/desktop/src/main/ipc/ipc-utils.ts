import type { EditHistoryState } from "../../shared/ipc";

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
