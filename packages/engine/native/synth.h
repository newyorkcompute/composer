#pragma once

#include <memory>
#include <optional>
#include <vector>

#include "note-source.h"
#include "waves.h"

namespace composer {

constexpr size_t MAX_OSCILLATORS = 8;
constexpr size_t MAX_FORMANTS = 4;

/// The sound of a synth. Times are in seconds, and playing softer darkens it.
struct Patch {
  struct Oscillator {
    Wave wave;
    float level;
    /// Multiple of the note's frequency.
    float ratio;
    float cents;
    /// Unless it is zero, the oscillator fades out over this long, and stands out more the harder
    /// the note is hit.
    float strike;
  };
  /// Opens by `sweep` octaves at the start of each note, then settles.
  struct Filter {
    float cutoff, q, sweep, decay;
  };
  /// A resonance that makes the sound of a vowel, together with others.
  struct Formant {
    float hz, q, level;
  };

  float level;
  float attack, decay, sustain, release;
  std::optional<Filter> filter;
  /// Zero for no vibrato.
  float vibratoHz, vibratoCents;
  std::vector<Formant> formants;
  std::vector<Oscillator> oscillators;
};

std::unique_ptr<NoteSource> createSynth(Patch patch, double sampleRate);

}  // namespace composer
