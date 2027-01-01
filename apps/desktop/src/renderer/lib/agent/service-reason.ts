import {
  MUSIC_PROVIDER_CAPABILITIES,
  MUSIC_PROVIDER_NAMES,
  musicProviderFor,
  musicProviderSupports,
  type MusicProviderCapability,
  type MusicProviderId,
  type MusicProviderStatus,
} from "@composer/ai-music/music-provider";

interface MusicJob {
  capability: MusicProviderCapability;
  /** What a service without the capability can't do. */
  name: string;
  /** The service that made the clip goes first. */
  continuesClip?: boolean;
  /** Why another service did it although the picked one can do such jobs. */
  handedOver?: Readonly<Partial<Record<MusicProviderId, string>>>;
}

/** The chat's tools that can need another music service than the picked one. */
const TOOL_JOBS: Readonly<Partial<Record<string, MusicJob>>> = {
  addLayer: {
    capability: "addLayer",
    name: "add parts to a song",
    handedOver: { lyria: "Google Lyria was blocked", mureka: "Mureka can’t write this kind of part" },
  },
  inpaintAudioSelection: { capability: "inpaint", name: "change part of a song", continuesClip: true },
  extendAudioClip: { capability: "inpaint", name: "extend a song", continuesClip: true },
  generateAudioWithReference: { capability: "referenceConditioning", name: "follow a reference" },
  generateAudioFromPlan: { capability: "compositionPlan", name: "follow a song plan" },
};

/**
 * Why a tool uses another music service than the picked one, such as "Mureka can’t add parts to a
 * song". Null when it doesn't. `madeWith` names the service once the tool is done.
 */
export function serviceReason(
  toolName: string,
  status: MusicProviderStatus,
  madeWith?: unknown,
): string | null {
  const job = TOOL_JOBS[toolName];
  if (!job) return null;
  const picked = status.activeProviderId;
  const service = musicProviderFor(status, job.capability);
  if (service && service !== picked) {
    const canWithKey = musicProviderSupports(MUSIC_PROVIDER_CAPABILITIES[picked], job.capability);
    return `${MUSIC_PROVIDER_NAMES[picked]} can’t ${job.name}${canWithKey ? " on credits" : ""}`;
  }
  const isOther = typeof madeWith === "string" && !madeWith.startsWith(MUSIC_PROVIDER_NAMES[picked]);
  if (!isOther) return null;
  return job.continuesClip ? "it made the original clip" : (job.handedOver?.[picked] ?? null);
}

/** What to know before picking a music model that can't add parts. Null for one that can. */
export function addPartsHint(status: MusicProviderStatus): string | null {
  const service = musicProviderFor(status, "addLayer");
  if (service === status.activeProviderId) return null;
  return `Can’t add parts to a song${service ? `, so ${MUSIC_PROVIDER_NAMES[service]} does` : ""}`;
}
