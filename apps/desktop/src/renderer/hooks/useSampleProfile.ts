"use client";

import { useCallback, useState } from "react";
import type { AudioClip, StoreAction } from "@composer/song";
import { clipSampleProfile, sampleProfilePatches } from "@composer/song/sample-profile";
import { executeChatTool } from "@/lib/agent/chat-tools";
import { withEditorToolLock } from "@/lib/agent/editor-tool-lock";
import { isMusicCancelledError } from "@composer/ai-music/errors";
import { downloadStemModel } from "@/lib/stems/stem-model-download";
import { correctSample, type SampleCorrection } from "@/lib/sample-profile/correct-sample";
import { dispatchAndRender } from "./dispatch-and-render";
import { useProjectStore } from "./useProjectStore";
import { useStableChatToolDeps } from "./useStableChatToolDeps";

function downloadProblem(error: unknown): string {
  if (isMusicCancelledError(error)) return "Stopped before the bass and drums.";
  return error instanceof Error ? error.message : "The stem model could not be downloaded.";
}

/** What Composer knows about an audio clip's file, and how to find out or correct it. */
export function useSampleProfile(clip: AudioClip) {
  const { store, dispatch, projectGeneration } = useProjectStore();
  const deps = useStableChatToolDeps(
    store,
    useCallback((action: StoreAction) => dispatchAndRender(dispatch, action), [dispatch]),
    projectGeneration,
  );
  const [isListening, setIsListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const listen = async () => {
    setIsListening(true);
    setProblem(null);
    // The same as when the chat does it, so both save the same thing.
    const understand = (listenAgain: boolean) =>
      withEditorToolLock(() =>
        executeChatTool("understandSample", { clipId: clip.id, listenAgain }, deps),
      );
    try {
      let result = await understand(true);
      if (result.needsStemModel) {
        // Outside the lock, so that the chat can go on meanwhile.
        const problem = await downloadStemModel().then(() => null, downloadProblem);
        if (problem) return setProblem(problem);
        result = await understand(false);
      }
      const said = result.problem ?? result.error ?? result.reason;
      if (typeof said === "string") setProblem(said);
    } catch {
      setProblem("Could not read this clip's audio.");
    } finally {
      setIsListening(false);
    }
  };

  const profile = clipSampleProfile(clip);
  const correct = (correction: SampleCorrection) => {
    const { committed } = store;
    const corrected = profile && correctSample(profile, clip, committed.tempo, correction);
    if (!corrected) return;
    dispatch({
      type: "COMMIT_PATCHES",
      patches: sampleProfilePatches(committed, clip.id, corrected),
    });
  };

  return { profile, isListening, problem, listen, correct };
}
