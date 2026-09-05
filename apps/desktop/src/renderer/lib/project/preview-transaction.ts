import { getActiveTake } from "./store";
import type { PreviewTake, PreviewTransaction, ProjectStore } from "./types";

/** Merges active preview patches onto new takes so layered requests accumulate. */
export function mergeIntoPreview(
  store: ProjectStore,
  transaction: PreviewTransaction,
): PreviewTransaction {
  const activeTake = getActiveTake(store);
  if (!activeTake) return transaction;
  const takes: PreviewTake[] = transaction.takes.map((take) => ({
    ...take,
    patches: [...activeTake.patches, ...take.patches],
    commitOnlyPatches: [
      ...(activeTake.commitOnlyPatches ?? []),
      ...(take.commitOnlyPatches ?? []),
    ],
  }));
  return { takes, activeTakeId: transaction.activeTakeId };
}
