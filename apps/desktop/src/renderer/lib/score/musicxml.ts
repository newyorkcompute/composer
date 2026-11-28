import type { NoteName, ScaleName } from "@composer/desktop/shared/music-theory";
import {
  createClipId,
  createNoteId,
  expandedMidiClipNotes,
  type MidiClip,
  type MidiNote,
  type Project,
  type TrackId,
} from "@/lib/project";
import {
  beatsToMusicXmlDuration,
  divisionsForBeatUnit,
  durationToMusicXmlType,
  musicXmlDurationToBeats,
} from "./duration";
import { midiPitchToSpelling } from "./pitch-spelling";
import {
  clipNotesToScoreModel,
  type ScoreEvent,
  type ScoreModel,
} from "./midi-to-score";

export class MusicXmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MusicXmlError";
  }
}

/** @deprecated Prefer MusicXmlError — kept for existing import call sites/tests. */
export class MusicXmlImportError extends MusicXmlError {
  constructor(message: string) {
    super(message);
    this.name = "MusicXmlImportError";
  }
}

type XmlElement = {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
};

function parseXmlDocument(xml: string): XmlElement {
  if (typeof globalThis.DOMParser !== "undefined") {
    const doc = new globalThis.DOMParser().parseFromString(xml, "text/xml");
    const parseError = doc.querySelector("parsererror");
    if (parseError) {
      throw new MusicXmlImportError(parseError.textContent ?? "Invalid MusicXML.");
    }
    return domNodeToElement(doc.documentElement);
  }
  return parseXmlFallback(xml);
}

function domNodeToElement(node: Element): XmlElement {
  const attrs: Record<string, string> = {};
  for (const attr of node.attributes) {
    attrs[attr.name] = attr.value;
  }
  const children: XmlElement[] = [];
  let text = "";
  for (const child of node.childNodes) {
    if (child.nodeType === 1) {
      children.push(domNodeToElement(child as Element));
    } else if (child.nodeType === 3) {
      text += child.textContent ?? "";
    }
  }
  return {
    name: node.tagName,
    attrs,
    children,
    text: text.trim(),
  };
}

function parseXmlFallback(xml: string): XmlElement {
  const stack: XmlElement[] = [];
  const root: XmlElement = { name: "root", attrs: {}, children: [], text: "" };
  stack.push(root);
  const tagRe = /<\/?([a-zA-Z0-9:-]+)([^>]*?)(\/)?>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(xml)) !== null) {
    const textChunk = match[4];
    if (textChunk?.trim()) {
      const current = stack[stack.length - 1];
      current.text = `${current.text}${textChunk.trim()}`;
      continue;
    }

    const full = match[0];
    const name = match[1];
    if (!name) continue;
    const attrSrc = match[2] ?? "";
    if (full.startsWith("</")) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([a-zA-Z0-9:-]+)="([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRe.exec(attrSrc)) !== null) {
      attrs[attrMatch[1]] = attrMatch[2];
    }
    const element: XmlElement = { name, attrs, children: [], text: "" };
    stack[stack.length - 1].children.push(element);
    if (!full.endsWith("/>")) {
      stack.push(element);
    }
  }
  const first = root.children[0];
  if (!first) {
    throw new MusicXmlImportError("MusicXML has no root element.");
  }
  return first;
}

function findChild(parent: XmlElement, name: string): XmlElement | undefined {
  return parent.children.find(
    (c) => c.name === name || c.name.endsWith(`:${name}`),
  );
}

function findChildren(parent: XmlElement, name: string): XmlElement[] {
  return parent.children.filter(
    (c) => c.name === name || c.name.endsWith(`:${name}`),
  );
}

function childText(parent: XmlElement, name: string): string | undefined {
  return findChild(parent, name)?.text;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function clefXml(clef: "treble" | "bass"): string {
  if (clef === "bass") {
    return `<clef><sign>F</sign><line>4</line></clef>`;
  }
  return `<clef><sign>G</sign><line>2</line></clef>`;
}

function eventToNoteXml(
  event: ScoreEvent,
  divisions: number,
  beatUnit: number,
  key: NoteName,
  scale: ScaleName,
  chord: boolean,
): string {
  const duration = beatsToMusicXmlDuration(
    event.durationBeats,
    beatUnit,
    divisions,
  );
  const type = durationToMusicXmlType(event.type);
  const dotTags =
    event.dots > 0
      ? `${"<dot/>".repeat(event.dots)}`
      : "";
  const chordTag = chord ? "<chord/>" : "";

  if (event.kind === "rest") {
    return `<note>${chordTag}<rest/><duration>${duration}</duration>${dotTags}<type>${type}</type></note>`;
  }

  const [firstPitch, ...rest] = event.pitches;
  const spelling = midiPitchToSpelling(firstPitch, key, scale);
  const head = `<note>${chordTag}<pitch><step>${spelling.step}</step>${
    spelling.alter !== 0 ? `<alter>${spelling.alter}</alter>` : ""
  }<octave>${spelling.octave}</octave></pitch><duration>${duration}</duration>${dotTags}<type>${type}</type></note>`;

  const chordMembers = rest.map((pitch) => {
    const s = midiPitchToSpelling(pitch, key, scale);
    return `<note><chord/><pitch><step>${s.step}</step>${
      s.alter !== 0 ? `<alter>${s.alter}</alter>` : ""
    }<octave>${s.octave}</octave></pitch><duration>${duration}</duration>${dotTags}<type>${type}</type></note>`;
  });

  return head + chordMembers.join("");
}

function wrapPartwiseScore(
  title: string,
  partName: string,
  partBody: string,
): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1">
<work><work-title>${escapeXml(title)}</work-title></work>
<part-list>
<score-part id="P1"><part-name>${escapeXml(partName)}</part-name></score-part>
</part-list>
${partBody}
</score-partwise>`;
}

function scoreModelToMeasuresXml(model: ScoreModel): string {
  const divisions = divisionsForBeatUnit(model.beatUnit);
  return model.measures
    .map((measure, index) => {
      const attributes =
        index === 0
          ? `<attributes>
<divisions>${divisions}</divisions>
<key><fifths>${model.fifths}</fifths></key>
<time><beats>${model.beatsPerBar}</beats><beat-type>${model.beatUnit}</beat-type></time>
${clefXml(model.clef)}
</attributes>`
          : "";
      const notes = measure.events
        .map((event) =>
          eventToNoteXml(
            event,
            divisions,
            model.beatUnit,
            model.key,
            model.scale,
            false,
          ),
        )
        .join("");
      return `<measure number="${measure.index + 1}">${attributes}${notes}</measure>`;
    })
    .join("");
}

export function exportClipMusicXml(
  clip: {
    name: string;
    notes: readonly MidiNote[];
    startBeat: number;
    durationBeats: number;
  },
  projectMeta: {
    title: string;
    key: NoteName;
    scale: ScaleName;
    timeSignature: { beatsPerBar: number; beatUnit: number };
  },
): string {
  const model = clipNotesToScoreModel(clip.notes, {
    clipStartBeat: clip.startBeat,
    clipDurationBeats: clip.durationBeats,
    key: projectMeta.key,
    scale: projectMeta.scale,
    beatsPerBar: projectMeta.timeSignature.beatsPerBar,
    beatUnit: projectMeta.timeSignature.beatUnit,
  });
  const part = `<part id="P1">${scoreModelToMeasuresXml(model)}</part>`;
  return wrapPartwiseScore(projectMeta.title, clip.name, part);
}

export function projectHasExportableMusicXml(project: Project): boolean {
  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    for (const clip of track.clips) {
      if (expandedMidiClipNotes(clip).length > 0) {
        return true;
      }
    }
  }
  return false;
}

function trackNotesToScore(project: Project, notes: MidiNote[]): ScoreModel {
  const endBeat = notes.reduce(
    (max, n) => Math.max(max, n.startBeat + n.durationBeats),
    0,
  );
  const durationBeats = Math.max(
    endBeat,
    project.timeSignature.beatsPerBar * project.lengthBars,
  );
  return clipNotesToScoreModel(notes, {
    clipStartBeat: 0,
    clipDurationBeats: durationBeats,
    key: project.key,
    scale: project.scale,
    beatsPerBar: project.timeSignature.beatsPerBar,
    beatUnit: project.timeSignature.beatUnit,
  });
}

export function exportProjectMusicXml(project: Project): string {
  const parts: string[] = [];
  let partIndex = 1;

  for (const track of project.tracks) {
    if (track.kind !== "midi") continue;
    const notes: MidiNote[] = [];
    for (const clip of track.clips) {
      notes.push(...expandedMidiClipNotes(clip));
    }
    notes.sort((a, b) => a.startBeat - b.startBeat);
    if (notes.length === 0) continue;

    const model = trackNotesToScore(project, notes);
    const measures = scoreModelToMeasuresXml(model);

    const partId = `P${partIndex}`;
    parts.push(
      `<score-part id="${partId}"><part-name>${escapeXml(track.name)}</part-name></score-part>`,
    );
    parts.push(`<part id="${partId}">${measures}</part>`);
    partIndex++;
  }

  if (parts.length === 0) {
    throw new MusicXmlError("Project has no exportable MIDI notes.");
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1">
<work><work-title>${escapeXml(project.name)}</work-title></work>
<part-list>
${parts.filter((p) => p.startsWith("<score-part")).join("\n")}
</part-list>
${parts.filter((p) => p.startsWith("<part")).join("\n")}
</score-partwise>`;
}

const STEP_TO_SEMITONE: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function pitchElementToMidi(pitch: XmlElement): number {
  const step = childText(pitch, "step") ?? "C";
  const alter = Number(childText(pitch, "alter") ?? "0");
  const octave = Number(childText(pitch, "octave") ?? "4");
  const pc = (STEP_TO_SEMITONE[step[0]] ?? 0) + alter;
  return (octave + 1) * 12 + ((pc % 12) + 12) % 12;
}

export function importMusicXmlToClip(
  xmlText: string,
  trackId: TrackId,
  project: Project,
  startBeat = 0,
): MidiClip {
  const imported = importMusicXmlToNotes(xmlText, startBeat);
  return {
    id: createClipId("import"),
    trackId,
    name: imported.name,
    startBeat,
    durationBeats: Math.max(
      imported.durationBeats,
      project.timeSignature.beatsPerBar,
    ),
    locked: false,
    notes: imported.notes,
  };
}

export function importMusicXmlToNotes(
  xml: string,
  clipStartBeat: number,
): {
  name: string;
  notes: MidiNote[];
  durationBeats: number;
  timeSignature?: { beatsPerBar: number; beatUnit: number };
  fifths?: number;
} {
  const root = parseXmlDocument(xml);
  const score =
    root.name.includes("score-partwise") || root.name === "score-partwise"
      ? root
      : findChild(root, "score-partwise");
  if (!score) {
    throw new MusicXmlImportError("Expected score-partwise root.");
  }

  const partList = findChild(score, "part-list");
  let resolvedName = "Imported";
  if (partList) {
    const scorePart = findChild(partList, "score-part");
    const pn = findChild(scorePart ?? partList, "part-name");
    if (pn?.text) resolvedName = pn.text;
  }

  const part = findChild(score, "part") ?? score.children.find((c) => c.name.endsWith("part"));
  if (!part) {
    throw new MusicXmlImportError("MusicXML has no part.");
  }

  const measures = findChildren(part, "measure");
  if (measures.length === 0) {
    throw new MusicXmlImportError("MusicXML part has no measures.");
  }

  let divisions = 8;
  let beatUnit = 4;
  let beatsPerBar = 4;
  let fifths: number | undefined;
  let measureStartBeat = 0;
  const notes: MidiNote[] = [];

  for (const measure of measures) {
    const attributes = findChild(measure, "attributes");
    if (attributes) {
      const divText = childText(attributes, "divisions");
      if (divText) divisions = Number(divText);
      const key = findChild(attributes, "key");
      const fifthsText = key ? childText(key, "fifths") : undefined;
      if (fifthsText) fifths = Number(fifthsText);
      const time = findChild(attributes, "time");
      if (time) {
        beatsPerBar = Number(childText(time, "beats") ?? beatsPerBar);
        beatUnit = Number(childText(time, "beat-type") ?? beatUnit);
      }
    }

    const measureDurationBeats = beatsPerBar * (4 / beatUnit);
    let cursorDivisions = 0;

    for (const child of measure.children) {
      if (!child.name.endsWith("note")) continue;
      const isChord = Boolean(findChild(child, "chord"));
      const duration = Number(childText(child, "duration") ?? "0");
      const startBeat =
        clipStartBeat +
        measureStartBeat +
        musicXmlDurationToBeats(cursorDivisions, divisions, beatUnit);

      if (findChild(child, "rest")) {
        if (!isChord) cursorDivisions += duration;
        continue;
      }

      const pitch = findChild(child, "pitch");
      if (!pitch) {
        if (!isChord) cursorDivisions += duration;
        continue;
      }

      const velocity = 100;
      notes.push({
        id: createNoteId("import"),
        pitch: pitchElementToMidi(pitch),
        startBeat,
        durationBeats: musicXmlDurationToBeats(duration, divisions, beatUnit),
        velocity,
      });
      if (!isChord) cursorDivisions += duration;
    }

    measureStartBeat += measureDurationBeats;
  }

  const durationBeats = Math.max(
    measureStartBeat,
    notes.reduce((max, n) => Math.max(max, n.startBeat + n.durationBeats - clipStartBeat), 0),
  );

  return {
    name: resolvedName,
    notes,
    durationBeats,
    timeSignature: { beatsPerBar, beatUnit },
    fifths,
  };
}