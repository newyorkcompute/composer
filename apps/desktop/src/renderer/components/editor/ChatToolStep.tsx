"use client";

import type { ReactNode } from "react";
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
import { MUSIC_PROVIDER_NAMES } from "@composer/ai-music/music-provider";
import type { ToolOutcome, ToolStep } from "@/lib/agent/tool-parts";
import { ComposingWave } from "./ComposingWave";
import { StemSplitLabel } from "./StemProgressStatus";
import { ToolElapsedTime } from "./ToolElapsedTime";

const TOOL_LABELS: Record<string, string> = {
  getProjectOverview: "Reading project",
  getMidiNotes: "Reading MIDI",
  editNotes: "Editing notes",
  writeMidi: "Writing MIDI",
  // Tools that older saved chats used.
  generateMidiChords: "Writing MIDI chords",
  generateMidiBass: "Writing MIDI bass",
  generateMidiDrums: "Writing MIDI drums",
  generateMidiMelody: "Writing a MIDI melody",
  generateMidiDropPack: "Writing a MIDI drop pack",
  generateChords: "Writing MIDI chords",
  generateBass: "Writing MIDI bass",
  generateDrums: "Writing MIDI drums",
  generateMelodyContinuation: "Writing a MIDI melody",
  generateDropPack: "Writing a MIDI drop pack",
  addSection: "Editing sections",
  updateSection: "Editing sections",
  removeSection: "Editing sections",
  generateAudio: "Composing audio",
  draftCompositionPlan: "Drafting composition plan",
  generateAudioFromPlan: "Composing full arrangement",
  inpaintAudioSelection: "Regenerating audio selection",
  extendAudioClip: "Writing more of the song",
  generateAudioWithReference: "Generating audio with reference conditioning",
  analyzeAudio: "Analyzing audio",
  understandSample: "Understanding the sample",
  listenToAudio: "Listening",
  addLayer: "Writing a layer that fits",
  switchTake: "Switching takes",
  separateAudioStems: "Separating audio stems",
  searchSplice: "Searching Splice",
  addSpliceSound: "Adding a Splice sound",
  createTrack: "Creating track",
  setTrackInstrument: "Changing the instrument",
  getPluginSettings: "Reading the plugin’s settings",
  setPluginSettings: "Changing the plugin’s sound",
  searchSerumPresets: "Looking through Serum’s presets",
  loadSerumPreset: "Loading a Serum preset",
  repeatClips: "Repeating clips",
  moveClips: "Moving clips",
  deleteClips: "Deleting clips",
  renameClip: "Renaming clip",
  splitClips: "Splitting clips",
  trimClip: "Trimming clip",
  setClipLevels: "Setting clip volume and fades",
  moveClipsToTrack: "Moving clips to track",
  setTrackMute: "Updating track mute",
  setTrackSolo: "Updating track solo",
  mixTracks: "Adjusting the mix",
  automateTracks: "Drawing automation",
  renameTracks: "Renaming tracks",
  groupTracks: "Grouping tracks",
  addSharedEffect: "Adding a shared effect",
  removeGroupOrEffect: "Adjusting the mix",
  arrangeSong: "Arranging the song",
  editSections: "Editing sections",
  setTempo: "Setting tempo",
  setTimeSignature: "Setting time signature",
  setKey: "Setting key",
  // Only in chats from before setKey did this too.
  setScale: "Setting scale",
};

/** The tools that wait for a music service to make new sound. */
const COMPOSING_TOOLS = new Set([
  "generateAudio",
  "generateAudioFromPlan",
  "generateAudioWithReference",
  "inpaintAudioSelection",
  "extendAudioClip",
  "addLayer",
]);

/** Tools that use the same service whichever music model is picked, so the step always names it. */
const FIXED_SERVICES: Record<string, string> = {
  addLayer: MUSIC_PROVIDER_NAMES.lyria,
};

/** The tools that split audio on this computer, which can take a while. */
const STEM_TOOLS = new Set(["separateAudioStems", "understandSample"]);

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
export function ChatToolStep({ step: { toolName, outcome, details, madeWith } }: { step: ToolStep }) {
  const label = TOOL_LABELS[toolName] ?? toolName;
  const service = madeWith ?? FIXED_SERVICES[toolName];
  if (outcome === "running") {
    return (
      <>
        <TraceLine>
          <TraceTitle running>{label}</TraceTitle>
          {service && <TraceStatus>{service}</TraceStatus>}
          <ToolElapsedTime toolName={toolName} />
        </TraceLine>
        {COMPOSING_TOOLS.has(toolName) && <ComposingWave />}
        {STEM_TOOLS.has(toolName) && <StemSplitLabel />}
      </>
    );
  }

  const { icon, status } = OUTCOMES[outcome];
  const line = (
    <>
      <TraceIcon>{icon}</TraceIcon>
      <TraceTitle>{label}</TraceTitle>{" "}
      {status}
      {service && <TraceStatus>{service}</TraceStatus>}
    </>
  );
  if (details.length === 0) return <TraceLine>{line}</TraceLine>;
  return (
    <TraceCollapsible>
      <TraceTrigger>{line}</TraceTrigger>
      <TraceContent>
        <p className="leading-5 whitespace-pre-line">{details.join("\n")}</p>
      </TraceContent>
    </TraceCollapsible>
  );
}
