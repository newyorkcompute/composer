"use client";

import { useState, type ReactNode } from "react";
import { Check, CircleHelp, Square, X } from "lucide-react";

import {
  TraceCollapsible,
  TraceContent,
  TraceIcon,
  TraceLine,
  TraceStatus,
  TraceTitle,
  TraceTrigger,
} from "@/components/ui/trace";
import {
  MUSIC_PROVIDER_NAMES,
  musicProviderFor,
  type MusicProviderStatus,
} from "@composer/ai-music/music-provider";
import { getMusicProviderSelectionSnapshot } from "@/hooks/music-provider-selection";
import { serviceReason } from "@/lib/agent/service-reason";
import { toolLabel } from "@/lib/agent/tool-labels";
import type { ToolOutcome, ToolStep } from "@/lib/agent/tool-parts";
import { COMPOSING_TOOLS } from "../../../shared/paid-calls";
import { AccountPageButton } from "./AccountPageButton";
import { ComposedSound } from "./ComposedSound";
import { StemSplitLabel } from "./StemProgressStatus";
import { ToolElapsedTime } from "./ToolElapsedTime";
import { WorkingLine } from "./WorkingLine";

/** The tools that split audio on this computer, which can take a while. */
const STEM_TOOLS = new Set(["separateAudioStems", "understandSample", "addLayer"]);

const OUTCOMES: Record<
  Exclude<ToolOutcome, "running">,
  { icon: ReactNode; status?: ReactNode }
> = {
  done: { icon: <Check /> },
  failed: { icon: <X />, status: <TraceStatus tone="destructive">Didn’t work</TraceStatus> },
  stopped: { icon: <Square />, status: <TraceStatus>Stopped</TraceStatus> },
  "needs-ok": { icon: <CircleHelp />, status: <TraceStatus>Needs your OK</TraceStatus> },
  "needs-splice": { icon: <CircleHelp />, status: <TraceStatus>Not connected</TraceStatus> },
};

/** One thing the assistant did. Opens to show what changed, or why nothing did. */
export function ChatToolStep({ step }: { step: ToolStep }) {
  const { toolName, outcome } = step;
  const isRunning = outcome === "running";
  return (
    <>
      {isRunning ? <RunningLine step={step} /> : <FinishedLine step={step} outcome={outcome} />}
      {COMPOSING_TOOLS.has(toolName) && (isRunning || outcome === "done") && (
        <ComposedSound isComposing={isRunning} clipIds={composedClipIds(step)} />
      )}
      {isRunning && STEM_TOOLS.has(toolName) && <StemSplitLabel />}
    </>
  );
}

/** A new part inside a clip also writes the rest of that clip again, as a clip of its own. */
const composedClipIds = ({ toolName, clipId, writtenClipIds }: ToolStep) =>
  toolName === "extendAudioClip" && clipId ? [clipId] : writtenClipIds;

/** The service that a new part is asked from. Not when Mureka is picked, which leaves some parts to Lyria. */
function runningService({ toolName }: ToolStep, status: MusicProviderStatus) {
  const id = toolName === "addLayer" ? musicProviderFor(status, "addLayer") : null;
  return id && !(id === "mureka" && status.activeProviderId === id) ? MUSIC_PROVIDER_NAMES[id] : undefined;
}

const becauseOf = (reason: string, service = "Another service") => `${service}, because ${reason}`;

function RunningLine({ step }: { step: ToolStep }) {
  // The one that was picked at the start, also after picking another.
  const [{ service, reason }] = useState(() => {
    const status = getMusicProviderSelectionSnapshot();
    return { service: runningService(step, status), reason: serviceReason(step.toolName, status) };
  });
  return (
    <>
      <WorkingLine label={toolLabel(step)}>
        {service && !reason && <TraceStatus>{service}</TraceStatus>}
        <ToolElapsedTime toolName={step.toolName} />
      </WorkingLine>
      {reason && (
        <p className="text-xs leading-5 text-muted-foreground">{becauseOf(reason, service)}</p>
      )}
    </>
  );
}

function FinishedLine({
  step,
  outcome,
}: {
  step: ToolStep;
  outcome: Exclude<ToolOutcome, "running">;
}) {
  const { icon, status } = OUTCOMES[outcome];
  const label = toolLabel(step);
  const service = step.madeWith;
  const line = (
    <>
      <TraceIcon>{icon}</TraceIcon>
      <TraceTitle title={label}>{label}</TraceTitle>{" "}
      {status}
      {service && <TraceStatus>{service}</TraceStatus>}
    </>
  );
  const details = step.serviceReason
    ? [becauseOf(step.serviceReason, step.madeWith?.split(" · ")[0]), ...step.details]
    : step.details;
  if (details.length === 0) return <TraceLine>{line}</TraceLine>;
  return (
    // Open from the start when it takes the person to go on.
    <TraceCollapsible defaultOpen={step.needsAccountPage}>
      <TraceTrigger>{line}</TraceTrigger>
      <TraceContent>
        <p className="leading-5 whitespace-pre-line">{details.join("\n")}</p>
        {step.needsAccountPage && (
          <div className="py-2">
            <AccountPageButton size="xs" />
          </div>
        )}
      </TraceContent>
    </TraceCollapsible>
  );
}
