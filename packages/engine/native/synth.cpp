#include "synth.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "biquad.h"
#include "voices.h"

namespace composer {

namespace {

// As in note-voices.ts of the app.
constexpr double MIDDLE_C_HZ = 261.63;
/// How far the filter follows the keyboard: 0 not at all, 1 exactly.
constexpr double FILTER_KEY_TRACKING = 0.5;
/// Octaves the filter closes between the hardest and the softest touch.
constexpr double SOFT_TOUCH_OCTAVES = 1.8;
constexpr double MAX_FILTER_HZ = 18000;
/// Closer than this to where it settles, relative to that, a filter stands still.
constexpr double SETTLED = 1e-5;

/// Goes towards a target, by the same share of what is left each frame.
struct Approach {
  double target = 0;
  double rest = 0;
  double restPerFrame = 0;

  double value() const { return target + rest; }
  void next() { rest *= restPerFrame; }
};

/// An exponential fall gets within 5% of its target after three time constants.
constexpr double timeConstant(double seconds) { return seconds / 3; }

struct SynthVoice {
  const Patch* patch;
  const Waves* waves;
  double sampleRate;
  float releaseSeconds;

  struct Oscillator {
    double hz;
    double octave;
    double position;
    Waves::Tone tone;
    Approach level;
  };
  Oscillator oscillators[MAX_OSCILLATORS];
  double vibratoPosition;
  /// How far the vibrato bends the pitch in each frame of a block, in octaves and as a ratio.
  double bends[MAX_BLOCK_FRAMES], bendRatios[MAX_BLOCK_FRAMES];

  Approach cutoff;
  bool isSettled;
  Biquad filter;
  Biquad::Memory filterMemory;
  Biquad formants[MAX_FORMANTS];
  Biquad::Memory formantMemory[MAX_FORMANTS];

  /// Of the attack, which goes up in a straight line.
  double framesUp, attackFrames;
  double peak;
  Approach level;

  Approach approach(double from, double target, double seconds) const {
    return {target, from - target, std::exp(-1 / (timeConstant(seconds) * sampleRate))};
  }

  void start(int pitch, float velocity) {
    const double noteHz = 440 * std::exp2((pitch - 69) / 12.0);
    for (size_t index = 0; index < patch->oscillators.size(); index += 1) {
      const auto& from = patch->oscillators[index];
      auto& oscillator = oscillators[index];
      oscillator.hz = noteHz * from.ratio * std::exp2(from.cents / 1200);
      oscillator.octave = waves->octave(oscillator.hz);
      oscillator.position = 0;
      oscillator.tone = waves->tone(from.wave, oscillator.hz);
      oscillator.level = from.strike > 0 ? approach(from.level * velocity, 0, from.strike)
                                         : Approach{from.level, 0, 0};
    }
    vibratoPosition = 0;

    if (const auto& from = patch->filter) {
      const double keyTracking = std::pow(noteHz / MIDDLE_C_HZ, FILTER_KEY_TRACKING);
      const double touch = std::exp2(-SOFT_TOUCH_OCTAVES * (1 - velocity));
      const double settled = std::min(MAX_FILTER_HZ, from->cutoff * keyTracking * touch);
      cutoff = approach(std::min(MAX_FILTER_HZ, settled * std::exp2(from->sweep)), settled, from->decay);
      isSettled = false;
      filterMemory = {};
    }
    for (size_t index = 0; index < patch->formants.size(); index += 1) {
      const auto& [hz, q, gain] = patch->formants[index];
      formants[index] = Biquad::bandPass(hz, q, sampleRate);
      formantMemory[index] = {};
    }

    framesUp = 0;
    attackFrames = patch->attack * sampleRate;
    peak = patch->level * velocity;
    level = approach(peak, peak * patch->sustain, patch->decay);
    // The fall starts between two frames.
    level.rest *= std::pow(level.restPerFrame, std::ceil(attackFrames) - attackFrames);
    releaseSeconds = static_cast<float>(timeConstant(patch->release));
  }

  /// A note that has faded away goes on in silence until it ends, as in the browser.
  bool hasEnded() const { return false; }

  static constexpr int SIDES = 1;
  void render(float* const* sides, int frames) {
    float* samples = sides[0];
    std::fill_n(samples, frames, 0.f);
    addOscillators(samples, frames);
    if (patch->filter) runFilter(samples, frames);
    if (!patch->formants.empty()) runFormants(samples, frames);
    for (int frame = 0; frame < frames; frame += 1) {
      if (framesUp < attackFrames) {
        samples[frame] *= static_cast<float>(peak * framesUp / attackFrames);
        framesUp += 1;
      } else {
        samples[frame] *= static_cast<float>(level.value());
        level.next();
      }
    }
  }

  void addOscillators(float* samples, int frames) {
    const bool vibrates = patch->vibratoHz > 0;
    if (vibrates) {
      const auto vibrato = waves->tone(Wave::SINE, patch->vibratoHz);
      for (int frame = 0; frame < frames; frame += 1) {
        bends[frame] = patch->vibratoCents * waves->next(vibrato, vibratoPosition) / 1200;
        bendRatios[frame] = std::exp2(bends[frame]);
      }
    }
    for (size_t index = 0; index < patch->oscillators.size(); index += 1) {
      auto& [hz, octave, position, tone, level] = oscillators[index];
      const Wave wave = patch->oscillators[index].wave;
      for (int frame = 0; frame < frames; frame += 1) {
        if (vibrates) tone = waves->tone(wave, hz * bendRatios[frame], octave + bends[frame]);
        samples[frame] += waves->next(tone, position) * static_cast<float>(level.value());
        level.next();
      }
    }
  }

  void runFilter(float* samples, int frames) {
    for (int frame = 0; frame < frames; frame += 1) {
      if (!isSettled) {
        isSettled = std::fabs(cutoff.rest) < SETTLED * cutoff.target;
        filter = Biquad::cut(false, static_cast<float>(cutoff.value()), patch->filter->q, sampleRate);
        cutoff.next();
      }
      samples[frame] = filter.next(filterMemory, samples[frame]);
    }
    filterMemory.clean();
  }

  void runFormants(float* samples, int frames) {
    for (int frame = 0; frame < frames; frame += 1) {
      float vowel = 0;
      for (size_t index = 0; index < patch->formants.size(); index += 1) {
        vowel += formants[index].next(formantMemory[index], samples[frame]) * patch->formants[index].level;
      }
      samples[frame] = vowel;
    }
    for (auto& memory : formantMemory) memory.clean();
  }
};

/// All synths share them. Only the main thread asks for them.
std::shared_ptr<const Waves> wavesAt(double sampleRate) {
  static std::pair<double, std::weak_ptr<const Waves>> known;
  auto waves = known.first == sampleRate ? known.second.lock() : nullptr;
  if (!waves) {
    waves = std::make_shared<const Waves>(sampleRate);
    known = {sampleRate, waves};
  }
  return waves;
}

class Synth : public Voices<SynthVoice> {
 public:
  Synth(Patch patch, double sampleRate)
      : Voices(sampleRate), patch_(std::move(patch)), waves_(wavesAt(sampleRate)) {}

 protected:
  bool start(SynthVoice& voice, int pitch, float velocity) override {
    voice.patch = &patch_;
    voice.waves = waves_.get();
    voice.sampleRate = sampleRate_;
    voice.start(pitch, velocity);
    return true;
  }

 private:
  Patch patch_;
  std::shared_ptr<const Waves> waves_;
};

}  // namespace

std::unique_ptr<NoteSource> createSynth(Patch patch, double sampleRate) {
  return std::make_unique<Synth>(std::move(patch), sampleRate);
}

}  // namespace composer
