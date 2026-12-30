"use client";

import { AudioLines, Loader2 } from "lucide-react";
import { DRUMS } from "@composer/listen/detect-drums";
import type { AudioClip } from "@composer/song";
import { NOTE_NAMES, type NoteName } from "@composer/song/music-theory";
import { transposeProfile, type SampleProfile } from "@composer/song/sample-profile";
import { Button } from "@composer/ui/components/button";
import { Input } from "@composer/ui/components/input";
import { SelectField } from "@composer/ui/components/select-field";
import { useSampleProfile } from "@/hooks/useSampleProfile";
import type { SampleCorrection } from "@/lib/sample-profile/correct-sample";
import {
  drumPatterns,
  formatBarList,
  sampleBars,
  type DrumPattern,
  type SampleBar,
} from "@/lib/sample-profile/sample-bars";
import { StemProgressLabel } from "./StemProgressStatus";

const DRUM_LABELS = { kick: "Kick", snare: "Snare", hat: "Hi-hat" };
const NO_CHORD = "–";
const UNSURE_BELOW = 0.7;
const MIN_BPM = 20;
const MAX_BPM = 400;

interface SampleProfileSectionProps {
  clip: AudioClip;
  tempoBpm: number;
  beatsPerBar: number;
}

/** What a sample plays, for the user to check and correct. The chat reads the same. */
export function SampleProfileSection({ clip, tempoBpm, beatsPerBar }: SampleProfileSectionProps) {
  const { profile, isListening, problem, listen, correct } = useSampleProfile(clip);
  return (
    <section
      className="editor-audio-editor-analysis editor-sample-profile"
      aria-label="What this sample plays"
    >
      <h2 className="editor-audio-editor-provenance-title">What this sample plays</h2>
      {isListening && (
        <p className="editor-audio-editor-analysis-status" role="status">
          Listening… <StemProgressLabel />
        </p>
      )}
      {problem && (
        <p className="editor-audio-editor-analysis-error" role="alert">
          {problem}
        </p>
      )}
      {profile ? (
        <ProfileDetails
          profile={profile}
          clip={clip}
          tempoBpm={tempoBpm}
          beatsPerBar={beatsPerBar}
          onCorrect={correct}
        />
      ) : (
        !isListening && (
          <p className="editor-audio-editor-analysis-hint">
            Finds the tempo, key, chords, bass notes and drum pattern, so the chat can write parts
            that fit. It’s free and nothing is uploaded.
          </p>
        )
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isListening}
        onClick={() => void listen()}
      >
        {isListening ? <Loader2 className="animate-spin" size={14} /> : <AudioLines size={14} />}
        {profile ? "Listen again" : "Understand this sample"}
      </Button>
    </section>
  );
}

function ProfileDetails({
  profile,
  clip,
  tempoBpm,
  beatsPerBar,
  onCorrect,
}: SampleProfileSectionProps & {
  profile: SampleProfile;
  onCorrect: (correction: SampleCorrection) => void;
}) {
  const { tempo, key } = transposeProfile(profile, clip.pitchSemitones ?? 0);
  const bars = sampleBars(profile, clip, { tempoBpm, beatsPerBar });
  const patterns = drumPatterns(bars);
  return (
    <>
      <div className="editor-sample-profile-facts">
        <label>
          <span>Tempo</span>
          <Input
            key={tempo?.bpm}
            type="number"
            min={MIN_BPM}
            max={MAX_BPM}
            step="any"
            defaultValue={tempo && String(tempo.bpm)}
            placeholder="Unknown"
            aria-label="Sample tempo in BPM"
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={({ currentTarget }) => {
              const bpm = currentTarget.valueAsNumber;
              if (bpm >= MIN_BPM && bpm <= MAX_BPM) {
                if (bpm !== tempo?.bpm) onCorrect({ type: "tempo", bpm });
              } else {
                currentTarget.value = String(tempo?.bpm ?? "");
              }
            }}
          />
          <small>{certaintyLabel(tempo)}</small>
        </label>
        <div>
          <span>Key</span>
          <SelectField
            size="sm"
            aria-label="Sample key"
            placeholder="Unknown"
            value={key ? `${key.root} ${key.scale}` : ""}
            onValueChange={(value) => {
              const [root, scale] = value.split(" ") as [NoteName, "major" | "minor"];
              onCorrect({ type: "key", root, scale });
            }}
          >
            {(["major", "minor"] as const).map((scale) =>
              NOTE_NAMES.map((root) => (
                <option key={`${root} ${scale}`} value={`${root} ${scale}`}>
                  {`${root} ${scale}`}
                </option>
              )),
            )}
          </SelectField>
          <small>{certaintyLabel(key)}</small>
        </div>
      </div>
      <ol className="editor-sample-profile-bars" aria-label="Chords and bass by bar">
        {bars.map((bar) => (
          <BarCard key={bar.bar} bar={bar} beatsPerBar={beatsPerBar} onCorrect={onCorrect} />
        ))}
      </ol>
      {profile.drums === undefined ? (
        <p className="editor-audio-editor-analysis-hint">
          The bass and drums haven’t been heard yet. Listen again to find them.
        </p>
      ) : patterns.length === 0 ? (
        <p className="editor-audio-editor-analysis-hint">No drums in this sample.</p>
      ) : (
        <div className="editor-sample-profile-drums">
          {patterns.map((pattern) => (
            <DrumGrid key={pattern.bars[0]} pattern={pattern} />
          ))}
        </div>
      )}
    </>
  );
}

function certaintyLabel(fact: { confidence: number; byHand?: true } | undefined): string {
  if (!fact) return "";
  return fact.byHand ? "Set by you" : `${Math.round(fact.confidence * 100)}% sure`;
}

function BarCard({
  bar: { bar, chords, bass },
  beatsPerBar,
  onCorrect,
}: {
  bar: SampleBar;
  beatsPerBar: number;
  onCorrect: (correction: SampleCorrection) => void;
}) {
  const barStart = (bar - 1) * beatsPerBar;
  return (
    <li>
      <span className="editor-sample-profile-bar-number">{bar}</span>
      {chords.map(({ beat, chord }, index) => (
        <div key={beat} data-unsure={(chord && chord.confidence < UNSURE_BELOW) || undefined}>
          <SelectField
            size="sm"
            aria-label={`Chord in bar ${bar}${beat === 1 ? "" : `, beat ${beat}`}`}
            title={chord ? `${Math.round(chord.confidence * 100)}% sure` : "No clear chord"}
            value={chord?.name ?? NO_CHORD}
            onValueChange={(name) =>
              onCorrect({
                type: "chord",
                startBeat: barStart + beat - 1,
                endBeat: barStart + (chords[index + 1]?.beat ?? beatsPerBar + 1) - 1,
                chord:
                  name === NO_CHORD
                    ? null
                    : {
                        root: name.replace("m", "") as NoteName,
                        quality: name.endsWith("m") ? "minor" : "major",
                      },
              })
            }
          >
            <option value={NO_CHORD}>{NO_CHORD}</option>
            {["", "m"].map((suffix) =>
              NOTE_NAMES.map((root) => (
                <option key={root + suffix} value={root + suffix}>
                  {root + suffix}
                </option>
              )),
            )}
          </SelectField>
        </div>
      ))}
      {bass.length > 0 && (
        <span className="editor-sample-profile-bass">
          <span className="sr-only">Bass </span>
          {bass.map(({ name }) => name).join(" ")}
        </span>
      )}
    </li>
  );
}

function DrumGrid({ pattern: { bars, drums } }: { pattern: DrumPattern }) {
  return (
    <figure>
      <figcaption>
        {bars.length === 1 ? "Bar" : "Bars"} {formatBarList(bars)}
      </figcaption>
      {DRUMS.map((drum) => {
        const steps = drums[drum];
        if (!steps) return null;
        const hits = [...steps].flatMap((step, index) => (step === "x" ? [index + 1] : []));
        return (
          <div key={drum}>
            <span>{DRUM_LABELS[drum]}</span>
            <div role="img" aria-label={`${DRUM_LABELS[drum]} on sixteenths ${hits.join(", ")}`}>
              {[...steps].map((step, index) => (
                <i
                  key={index}
                  data-hit={step === "x" || undefined}
                  data-beat={index % 4 === 0 || undefined}
                />
              ))}
            </div>
          </div>
        );
      })}
    </figure>
  );
}
