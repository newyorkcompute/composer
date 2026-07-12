import {
  melodyDirectionSchema,
  type MelodyDirection,
  type MelodyDirectionInput,
} from "@/lib/agent/schema";

export const DEFAULT_MELODY_DIRECTION: MelodyDirection = {
  relationship: "complementBass",
  density: "medium",
  contour: "mixed",
  register: "mid",
  rhythmicFeel: "straight",
};

export function withMelodyDirectionDefaults(
  input?: MelodyDirectionInput | null,
): MelodyDirection {
  const parsed = melodyDirectionSchema.safeParse(input ?? {});
  if (!parsed.success) {
    return { ...DEFAULT_MELODY_DIRECTION };
  }
  return { ...DEFAULT_MELODY_DIRECTION, ...parsed.data };
}

/** Infer melody direction from local prompt keywords when the planner is unavailable. */
export function inferMelodyDirectionFromPrompt(prompt: string): MelodyDirection {
  const lower = prompt.toLowerCase();
  const direction: MelodyDirectionInput = {};

  if (/\b(follow|mirror|double)\b.*\b(bass|groove)\b/i.test(prompt)) {
    direction.relationship = "followBass";
  } else if (
    /\b(with|against|complement|goes with|fit|match|alongside)\b.*\b(bass|groove|chord)\b/i.test(
      prompt,
    ) ||
    /\b(bass|groove)\b.*\b(with|together|along)\b/i.test(prompt)
  ) {
    direction.relationship = "complementBass";
  } else if (/\b(independent|solo|alone)\b/i.test(prompt)) {
    direction.relationship = "independent";
  }

  if (/\bsparse|minimal|space|breathing room\b/i.test(lower)) {
    direction.density = "sparse";
  } else if (/\b(dense|busy|packed|fill)\b/i.test(lower)) {
    direction.density = "dense";
  }

  if (/\b(arch|rise.*fall|peak)\b/i.test(lower)) {
    direction.contour = "arch";
  } else if (/\bwave|wavy|undulating\b/i.test(lower)) {
    direction.contour = "wave";
  } else if (/\b(descend|falling|downward)\b/i.test(lower)) {
    direction.contour = "descending";
  } else if (/\b(ascend|rising|upward|climb)\b/i.test(lower)) {
    direction.contour = "ascending";
  }

  if (/\b(low register|low melody|low lead)\b/i.test(lower)) {
    direction.register = "low";
  } else if (/\b(high register|high melody|high lead|top line)\b/i.test(lower)) {
    direction.register = "high";
  }

  if (/\b(syncop|off[- ]beat|swing)\b/i.test(lower)) {
    direction.rhythmicFeel = "syncopated";
  }

  return withMelodyDirectionDefaults(direction);
}
