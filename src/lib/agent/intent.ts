import { buildCompactProjectContext } from "@/lib/agent/context";
import { inferMelodyDirectionFromPrompt, withMelodyDirectionDefaults } from "@/lib/agent/melody-direction";
import {
  composerPlanResponseSchema,
  type ComposerPlan,
  type ComposerProjectContext,
  type MelodyDirection,
} from "@/lib/agent/schema";
import { agentTools, type AgentToolName } from "@/lib/agent/tools";
import {
  NoMidiTrackError,
  resolveMidiTrackForTool,
  type BarRange,
  type ProjectStore,
} from "@/lib/project";

export { buildCompactProjectContext };
export type { ComposerPlan, ComposerProjectContext };

export interface ComposerMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tool?: AgentToolName;
}

export interface IntentResult {
  tool: AgentToolName;
  trackId: string;
  barRange: BarRange;
  seed: number;
  reply: string;
  melodyDirection?: MelodyDirection;
}

const INTENT_PATTERNS: { pattern: RegExp; tool: AgentToolName; reply: string }[] = [
  { pattern: /\b(drop|pack|full)\b/i, tool: "generateDropPack", reply: "Generated three drop variations (A/B/C)." },
  { pattern: /\b(chord|pad|stab)\b/i, tool: "generateChords", reply: "Generated chord pad preview." },
  { pattern: /\b(melody|lead|hook|continue)\b/i, tool: "generateMelodyContinuation", reply: "Generated contextual lead preview for the selected bars." },
  { pattern: /\b(bass|sub|groove)\b/i, tool: "generateBass", reply: "Generated bass groove preview." },
  { pattern: /\b(drum|kick|snare|hat)\b/i, tool: "generateDrums", reply: "Generated drum pattern preview." },
];

export const DEFAULT_SUGGESTIONS = [
  "Generate a drop pack for bars 9–16",
  "Add four-on-the-floor drums",
  "Write a bass groove",
  "Extend the lead melody",
  "Add chord stabs",
];

export const DEFAULT_PROMPT = "Generate a drop pack for bars 9–16";

export function resolveLocalTargets(
  store: ProjectStore,
  tool: AgentToolName,
): {
  trackId: string;
  barRange: BarRange;
} {
  const barRange = store.committed.selection.barRange ?? { startBar: 8, endBar: 16 };
  const track = resolveMidiTrackForTool(
    store.committed,
    tool,
    store.committed.selection.trackIds,
  );
  return { trackId: track.id, barRange };
}

export function intentFromPlan(plan: ComposerPlan, store: ProjectStore): IntentResult {
  const { trackId, barRange } = resolveLocalTargets(store, plan.tool);
  return {
    tool: plan.tool,
    trackId,
    barRange,
    seed: plan.seed,
    reply: plan.reply,
    ...(plan.tool === "generateMelodyContinuation" && plan.melodyDirection
      ? { melodyDirection: withMelodyDirectionDefaults(plan.melodyDirection) }
      : {}),
  };
}

export function resolveIntent(prompt: string, store: ProjectStore): IntentResult {
  for (const { pattern, tool, reply } of INTENT_PATTERNS) {
    if (pattern.test(prompt)) {
      const { trackId, barRange } = resolveLocalTargets(store, tool);
      return {
        tool,
        trackId,
        barRange,
        seed: Date.now() % 10000,
        reply,
        ...(tool === "generateMelodyContinuation"
          ? { melodyDirection: inferMelodyDirectionFromPrompt(prompt) }
          : {}),
      };
    }
  }

  const { trackId, barRange } = resolveLocalTargets(store, "generateDropPack");
  return {
    tool: "generateDropPack",
    trackId,
    barRange,
    seed: Date.now() % 10000,
    reply: "Generated drop pack preview (default).",
  };
}

export async function fetchComposerPlan(
  prompt: string,
  context: ComposerProjectContext,
): Promise<ComposerPlan | null> {
  try {
    const response = await fetch("/api/composer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });

    if (!response.ok) {
      return null;
    }

    const json: unknown = await response.json();
    const parsed = composerPlanResponseSchema.safeParse(json);
    return parsed.success ? parsed.data.plan : null;
  } catch {
    return null;
  }
}

export function runLocalAgent(intent: IntentResult, store: ProjectStore) {
  const runner = agentTools[intent.tool];
  return runner({
    store,
    trackId: intent.trackId,
    barRange: intent.barRange,
    seed: intent.seed,
    melodyDirection: intent.melodyDirection,
  });
}

export { NoMidiTrackError };

export function createMessage(role: ComposerMessage["role"], content: string, tool?: AgentToolName): ComposerMessage {
  return { id: `msg-${crypto.randomUUID()}`, role, content, tool };
}
