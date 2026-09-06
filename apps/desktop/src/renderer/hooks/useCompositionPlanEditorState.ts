"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UIMessage } from "ai";

import type { CompositionPlan } from "@composer/desktop/shared/music-generation-schema";
import {
  collectDraftCompositionPlanSourceKeys,
  compositionPlanEditorReducer,
  createEditorSession,
  extractLatestDraftCompositionPlan,
  getUnsupportedPlanMessage,
  type CompositionPlanEditorAction,
  type CompositionPlanEditorSession,
  type CompositionPlanEditorSourceKind,
  type DraftPlanSource,
} from "@composer/desktop/shared/composition-plan-editor-model";

export interface ExternalPlanOpenRequest {
  clipId: string;
  plan: CompositionPlan;
}

export interface UseCompositionPlanEditorStateOptions {
  messages: readonly UIMessage[];
  persistenceKey: string;
  externalOpenRequest: ExternalPlanOpenRequest | null;
  onExternalOpenHandled?: () => void;
}

export interface UseCompositionPlanEditorStateResult {
  session: CompositionPlanEditorSession | null;
  unsupportedMessage: string | null;
  latestChatDraft: DraftPlanSource | null;
  hasUnopenedChatDraft: boolean;
  canUseLatestChatDraft: boolean;
  dispatch: (action: CompositionPlanEditorAction) => void;
  openLatestChatDraft: () => void;
  closeSession: () => void;
  replaceSessionFromPlan: (
    sourceKey: string,
    sourceKind: CompositionPlanEditorSourceKind,
    plan: CompositionPlan,
  ) => void;
}

export function useCompositionPlanEditorState(
  options: UseCompositionPlanEditorStateOptions,
): UseCompositionPlanEditorStateResult {
  const latestChatDraft = useMemo(
    () => extractLatestDraftCompositionPlan(options.messages),
    [options.messages],
  );

  const [session, setSession] = useState<CompositionPlanEditorSession | null>(null);
  const [unsupportedMessage, setUnsupportedMessage] = useState<string | null>(null);
  const sessionRef = useRef(session);
  const seenDraftKeysRef = useRef<Set<string>>(new Set());
  const hydratedRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  });

  const dispatch = useCallback((action: CompositionPlanEditorAction) => {
    setSession((current) => {
      if (!current) return current;
      return compositionPlanEditorReducer(current, action);
    });
  }, []);

  const replaceSessionFromPlan = useCallback(
    (
      sourceKey: string,
      sourceKind: CompositionPlanEditorSourceKind,
      plan: CompositionPlan,
    ) => {
      const unsupported = getUnsupportedPlanMessage(plan);
      if (unsupported) {
        setUnsupportedMessage(unsupported);
        setSession(null);
        return;
      }
      setUnsupportedMessage(null);
      setSession(createEditorSession({ sourceKey, sourceKind, plan }));
    },
    [],
  );

  const closeSession = useCallback(() => {
    setSession(null);
    setUnsupportedMessage(null);
  }, []);

  const openLatestChatDraft = useCallback(() => {
    if (!latestChatDraft) return;
    replaceSessionFromPlan(
      latestChatDraft.sourceKey,
      "chat-draft",
      latestChatDraft.plan,
    );
  }, [latestChatDraft, replaceSessionFromPlan]);

  useEffect(() => {
    setSession(null);
    setUnsupportedMessage(null);
    seenDraftKeysRef.current = new Set();
    hydratedRef.current = false;
  }, [options.persistenceKey]);

  useEffect(() => {
    const request = options.externalOpenRequest;
    if (!request) return;
    replaceSessionFromPlan(`clip:${request.clipId}`, "clip-plan", request.plan);
    options.onExternalOpenHandled?.();
  }, [
    options.externalOpenRequest,
    options.onExternalOpenHandled,
    replaceSessionFromPlan,
  ]);

  useEffect(() => {
    if (!latestChatDraft) {
      return;
    }

    if (!hydratedRef.current) {
      hydratedRef.current = true;
      seenDraftKeysRef.current = new Set(
        collectDraftCompositionPlanSourceKeys(options.messages),
      );
      return;
    }

    const current = sessionRef.current;
    if (current?.sourceKind === "clip-plan") {
      return;
    }

    if (seenDraftKeysRef.current.has(latestChatDraft.sourceKey)) {
      if (
        current?.sourceKind === "chat-draft" &&
        current.sourceKey !== latestChatDraft.sourceKey
      ) {
        replaceSessionFromPlan(
          latestChatDraft.sourceKey,
          "chat-draft",
          latestChatDraft.plan,
        );
      }
      return;
    }

    seenDraftKeysRef.current.add(latestChatDraft.sourceKey);
    replaceSessionFromPlan(
      latestChatDraft.sourceKey,
      "chat-draft",
      latestChatDraft.plan,
    );
  }, [latestChatDraft, options.messages, replaceSessionFromPlan]);

  const hasUnopenedChatDraft =
    latestChatDraft != null &&
    session == null &&
    !unsupportedMessage;

  const canUseLatestChatDraft =
    latestChatDraft != null &&
    (session == null ||
      session.sourceKind === "clip-plan" ||
      session.sourceKey !== latestChatDraft.sourceKey);

  return {
    session,
    unsupportedMessage,
    latestChatDraft,
    hasUnopenedChatDraft,
    canUseLatestChatDraft,
    dispatch,
    openLatestChatDraft,
    closeSession,
    replaceSessionFromPlan,
  };
}
