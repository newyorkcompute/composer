import type { AgentToolInput } from "@composer/assistant/agent-tools";
import type { SpliceSound } from "@composer/desktop/shared/splice";
import { barBeats } from "@composer/song/time-signature";
import { refreshSpliceConnection } from "@/hooks/splice-connection";
import { BARS_NOT_NAMED } from "@/lib/agent/bars-not-named";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { applyImportedAudio } from "@/lib/editor/editor-file-import";
import { errorMessage } from "@/lib/ipc-error-message";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";

const NOT_CONNECTED = {
  status: "splice-not-connected",
  message: "Splice is not connected.",
  note: "Composer's chat shows the user a Connect Splice button under your reply, and their next message comes once they are connected. Tell them in one sentence what you will do then, and stop: don't use another tool instead. In any other app, tell them to connect in the Splice tab of Composer's sample panel.",
};

/** What Splice found, so that the user is asked about a real sound by its real name. */
const foundSounds = new Map<string, SpliceSound>();

/** The last sound the user was asked about in the chat, and in which turn. One yes covers only this one. */
let chatOffer: { soundId: string; turn: number } | null = null;
/** The last sound that another app asked for. Apart, so that neither can use up the other's yes. */
let appOffer: string | null = null;

async function isConnected(): Promise<boolean> {
  return (await refreshSpliceConnection()).connected;
}

export async function spliceFailure(error: unknown): Promise<Record<string, unknown>> {
  // Splice may have ended the sign-in.
  if (!(await isConnected().catch(() => true))) return NOT_CONNECTED;
  return { ok: false, error: errorMessage(error, "Splice did not answer.") };
}

export async function runSearchSplice({
  query,
  kind,
  page = 1,
}: AgentToolInput<"searchSplice">): Promise<Record<string, unknown>> {
  if (!(await isConnected())) return NOT_CONNECTED;
  const { sounds, total, hasMore } = await window.composer.splice.search({ query, kind, page });
  for (const sound of sounds) foundSounds.set(sound.id, sound);
  return {
    ok: true,
    total,
    hasMore,
    sounds: sounds.map(({ id, page: listenUrl, ...sound }) => ({
      soundId: id,
      ...sound,
      listenUrl,
    })),
    note: "You cannot hear these. Show the user a few that fit, each with its name as a link to listenUrl, where they can listen.",
  };
}

export async function runAddSpliceSound(
  { soundId, startBar, trackId, confirmCredit }: AgentToolInput<"addSpliceSound">,
  deps: ChatToolDeps,
): Promise<Record<string, unknown>> {
  if (!(await isConnected())) return NOT_CONNECTED;
  const sound = foundSounds.get(soundId);
  if (!sound) {
    return { ok: false, error: "Find this sound with searchSplice first, and use its soundId." };
  }
  if (startBar === undefined) return BARS_NOT_NAMED;
  const project = deps.getStore().committed;
  if (trackId && !project.tracks.some(({ id, kind }) => id === trackId && kind === "audio")) {
    return { ok: false, error: `There is no audio track with the id ${trackId}.` };
  }

  // The model cannot agree for the user: the yes has to be their next message. For other apps,
  // which have no turns here, main/mcp/user-approval.ts asks in Composer's window.
  const turn = deps.getUserTurn?.();
  const wasOffered =
    turn === undefined
      ? appOffer === soundId
      : chatOffer?.soundId === soundId && turn === chatOffer.turn + 1;
  if (!confirmCredit || !wasOffered) {
    if (turn === undefined) appOffer = soundId;
    else chatOffer = { soundId, turn };
    return {
      status: "confirmation-required",
      message: `Adding "${sound.name}" from Splice uses 1 Splice credit, unless you downloaded it before.`,
      soundId,
      note: "Tell the user this and stop. Ask about one sound at a time: a yes covers only the last one. Once they agree in their next message, call addSpliceSound again with the same input and confirmCredit:true.",
    };
  }
  if (turn === undefined) appOffer = null;
  else chatOffer = null;

  const token = { projectGeneration: deps.getProjectGeneration(), importGeneration: 0 };
  const importContext = () => ({ projectGeneration: deps.getProjectGeneration() });
  const imported = await window.composer.splice.importSound(
    { id: sound.id, name: sound.name },
    importContext(),
  );
  if ("needsPlan" in imported) {
    return {
      ok: false,
      error:
        "Splice needs an active plan with credits to download this sound. Plans: https://splice.com/plans",
    };
  }
  const placement = await applyImportedAudio(
    imported,
    {
      startBeat: startBar * barBeats(project.timeSignature),
      ...(trackId ? { preferTrackId: trackId } : { forceNewTrack: true }),
    },
    token,
    {
      getGuard: () => ({ ...token, ...importContext() }),
      getProject: () => deps.getStore().committed,
      dispatch: deps.dispatch,
      cleanupStagedAsset,
      importContext,
    },
  );
  const { tempo, timeSignature } = deps.getStore().committed;
  return {
    ok: true,
    status: "sound-added",
    name: sound.name,
    trackId: placement.trackId,
    startBar: placement.startBeat / barBeats(timeSignature),
    durationBeats: placement.durationBeats,
    tempo,
    note: "The sound is on the timeline, with Undo. Splice does not allow its sounds to be used with generative AI, so no tool that uploads audio works on it.",
  };
}
