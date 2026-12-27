import type { AgentToolInput } from "@composer/assistant/agent-tools";
import type { SpliceSound } from "@composer/desktop/shared/splice";
import { barBeats } from "@composer/song/time-signature";
import type { ChatToolDeps } from "@/lib/agent/chat-tool-deps";
import { applyImportedAudio } from "@/lib/editor/editor-file-import";
import { cleanupStagedAsset } from "@/lib/music/cleanup-staged-asset";

const NOT_CONNECTED =
  "Splice is not connected. Tell the user to open the Splice tab in the sample panel on the left, click Connect Splice and sign in, then ask again.";

/** What Splice found, so that the user is asked about a real sound by its real name. */
const foundSounds = new Map<string, SpliceSound>();

/** The last sound the user was asked about, and in which turn. One yes covers only this one. */
let offer: { soundId: string; turn: number | undefined } | null = null;

async function isConnected(): Promise<boolean> {
  return (await window.composer.splice.status()).connected;
}

export async function runSearchSplice({
  query,
  kind,
  page = 1,
}: AgentToolInput<"searchSplice">): Promise<Record<string, unknown>> {
  if (!(await isConnected())) return { ok: false, error: NOT_CONNECTED };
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
  if (!(await isConnected())) return { ok: false, error: NOT_CONNECTED };
  const sound = foundSounds.get(soundId);
  if (!sound) {
    return { ok: false, error: "Find this sound with searchSplice first, and use its soundId." };
  }
  const project = deps.getStore().committed;
  if (trackId && !project.tracks.some(({ id, kind }) => id === trackId && kind === "audio")) {
    return { ok: false, error: `There is no audio track with the id ${trackId}.` };
  }

  // The model cannot agree for the user: the yes has to be their next message.
  const turn = deps.getUserTurn?.();
  const wasOffered =
    offer?.soundId === soundId &&
    (turn === undefined || offer.turn === undefined || turn === offer.turn + 1);
  if (!confirmCredit || !wasOffered) {
    offer = { soundId, turn };
    return {
      status: "confirmation-required",
      message: `Adding "${sound.name}" from Splice uses 1 Splice credit, unless you downloaded it before.`,
      soundId,
      note: "Tell the user this and stop. Ask about one sound at a time: a yes covers only the last one. Once they agree in their next message, call addSpliceSound again with the same input and confirmCredit:true.",
    };
  }
  offer = null;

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
      ...(startBar === undefined
        ? {}
        : { startBeat: startBar * barBeats(project.timeSignature) }),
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
