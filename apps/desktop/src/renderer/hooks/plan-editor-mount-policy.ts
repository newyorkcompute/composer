import type {
  PlanEditorMountResult,
  PlanEditorMountSource,
} from "@/hooks/useCompositionPlanEditorState";

export type PlanEditorMountIntent =
  | "open-chat-draft"
  | "use-latest-chat-draft"
  | "open-clip-request";

export interface PlanEditorMountState {
  mountedPlanSource: PlanEditorMountSource | null;
  planUnsupportedMessage: string | null;
}

export const emptyPlanEditorMountState: PlanEditorMountState = {
  mountedPlanSource: null,
  planUnsupportedMessage: null,
};

export function shouldPreserveCurrentSessionOnUnsupported(
  intent: PlanEditorMountIntent,
  hasActiveSession: boolean,
): boolean {
  return intent === "use-latest-chat-draft" && hasActiveSession;
}

export function applyPlanMountResultWithPolicy(
  current: PlanEditorMountState,
  intent: PlanEditorMountIntent,
  result: PlanEditorMountResult,
): PlanEditorMountState {
  if (result.ok) {
    return {
      mountedPlanSource: result.source,
      planUnsupportedMessage: null,
    };
  }

  const preserveCurrent = shouldPreserveCurrentSessionOnUnsupported(
    intent,
    current.mountedPlanSource != null,
  );

  return {
    mountedPlanSource: preserveCurrent ? current.mountedPlanSource : null,
    planUnsupportedMessage: result.unsupportedMessage,
  };
}
