import type { ToolStep } from "@/lib/agent/tool-parts";

/** While it runs, once it is done, and the verb before the name of a part that it wrote. */
type ToolLabel = readonly [running: string, done: string, verb?: string];

const TOOL_LABELS: Record<string, ToolLabel> = {
  getProjectOverview: ["Reading project", "Read the project"],
  getMidiNotes: ["Reading MIDI", "Read MIDI"],
  editNotes: ["Editing notes", "Edited notes"],
  writeMidi: ["Writing MIDI", "Wrote MIDI", "Wrote"],
  // Tools that older saved chats used.
  generateMidiChords: ["Writing MIDI chords", "Wrote MIDI chords"],
  generateMidiBass: ["Writing MIDI bass", "Wrote MIDI bass"],
  generateMidiDrums: ["Writing MIDI drums", "Wrote MIDI drums"],
  generateMidiMelody: ["Writing a MIDI melody", "Wrote a MIDI melody"],
  generateMidiDropPack: ["Writing a MIDI drop pack", "Wrote a MIDI drop pack"],
  generateChords: ["Writing MIDI chords", "Wrote MIDI chords"],
  generateBass: ["Writing MIDI bass", "Wrote MIDI bass"],
  generateDrums: ["Writing MIDI drums", "Wrote MIDI drums"],
  generateMelodyContinuation: ["Writing a MIDI melody", "Wrote a MIDI melody"],
  generateDropPack: ["Writing a MIDI drop pack", "Wrote a MIDI drop pack"],
  addSection: ["Editing sections", "Edited sections"],
  updateSection: ["Editing sections", "Edited sections"],
  removeSection: ["Editing sections", "Edited sections"],
  generateAudio: ["Composing audio", "Composed audio", "Made"],
  draftCompositionPlan: ["Drafting composition plan", "Drafted a composition plan"],
  generateAudioFromPlan: ["Composing full arrangement", "Composed the full arrangement", "Made"],
  inpaintAudioSelection: ["Regenerating audio selection", "Regenerated the audio selection"],
  extendAudioClip: ["Writing more of the song", "Wrote more of the song"],
  generateAudioWithReference: ["Generating audio with reference conditioning", "Generated audio from a reference", "Made"],
  analyzeAudio: ["Analyzing audio", "Analyzed audio"],
  understandSample: ["Understanding the sample", "Studied the sample"],
  turnIntoNotes: ["Finding the notes", "Found the notes", "Wrote"],
  listenToAudio: ["Listening", "Listened"],
  addLayer: ["Writing a layer that fits", "Wrote a layer that fits", "Added"],
  switchTake: ["Switching takes", "Switched takes"],
  separateAudioStems: ["Separating audio stems", "Separated audio stems"],
  searchSplice: ["Searching Splice", "Searched Splice"],
  addSpliceSound: ["Adding a Splice sound", "Added a Splice sound", "Added"],
  createTrack: ["Creating track", "Created a track"],
  setTrackInstrument: ["Changing the instrument", "Changed the instrument"],
  buildEffect: ["Building an effect", "Built an effect"],
  getBuiltEffect: ["Looking inside the effect", "Looked inside the effect"],
  changeBuiltEffect: ["Changing the effect", "Changed the effect"],
  getPluginSettings: ["Reading the plugin’s settings", "Read the plugin’s settings"],
  setPluginSettings: ["Changing the plugin’s sound", "Changed the plugin’s sound"],
  searchSerumPresets: ["Looking through Serum’s presets", "Looked through Serum’s presets"],
  loadSerumPreset: ["Loading a Serum preset", "Loaded a Serum preset"],
  repeatClips: ["Repeating clips", "Repeated clips"],
  moveClips: ["Moving clips", "Moved clips"],
  deleteClips: ["Deleting clips", "Deleted clips"],
  renameClip: ["Renaming clip", "Renamed a clip"],
  splitClips: ["Splitting clips", "Split clips"],
  trimClip: ["Trimming clip", "Trimmed a clip"],
  setClipLevels: ["Setting clip volume and fades", "Set clip volume and fades"],
  moveClipsToTrack: ["Moving clips to track", "Moved clips to another track"],
  setTrackMute: ["Updating track mute", "Changed track mute"],
  setTrackSolo: ["Updating track solo", "Changed track solo"],
  mixTracks: ["Adjusting the mix", "Adjusted the mix"],
  automateTracks: ["Drawing automation", "Drew automation"],
  renameTracks: ["Renaming tracks", "Renamed tracks"],
  groupTracks: ["Grouping tracks", "Grouped tracks"],
  addSharedEffect: ["Adding a shared effect", "Added a shared effect"],
  removeGroupOrEffect: ["Adjusting the mix", "Adjusted the mix"],
  arrangeSong: ["Arranging the song", "Arranged the song"],
  editSections: ["Editing sections", "Edited sections"],
  setTempo: ["Setting tempo", "Set the tempo"],
  setTimeSignature: ["Setting time signature", "Set the time signature"],
  setKey: ["Setting key", "Set the key"],
  // Only in chats from before setKey did this too.
  setScale: ["Setting scale", "Set the scale"],
};

/** What a tool does, or did if that worked, as in "Wrote Bass, bars 5–8". */
export function toolLabel({ toolName, outcome, wrote }: ToolStep): string {
  const label = TOOL_LABELS[toolName];
  if (!label) return toolName;
  const [running, done, verb] = label;
  if (outcome !== "done") return running;
  return verb && wrote ? `${verb} ${wrote}` : done;
}
