#pragma once

#include <array>
#include <atomic>
#include <cstdint>
#include <vector>

#include "score.h"
#include "voices.h"

namespace composer {

/// A recording that plays the notes of one pitch, or only those hit this hard. Several for the same
/// notes take turns, so that repeated hits don't sound like a machine.
struct Sample {
  int pitch;
  /// Up to but not including `maxVelocity`.
  float minVelocity, maxVelocity;
  /// With one side or two.
  AudioRef audio;
  /// Frames of the recording for each frame of the output.
  double rate;
  /// On top of the velocity.
  float level;
  /// The time constant with which it fades once the note ends. Zero lets it ring on.
  float releaseSeconds;
  /// A note cuts off those that still sound of the same group. Zero is none.
  uint32_t chokeGroup;
};

struct SampleVoice {
  const Audio* audio;
  double rate;
  float level;
  float releaseSeconds;
  uint32_t chokeGroup;
  double position;

  bool hasEnded() const { return position >= static_cast<double>(audio->frames()); }
  static constexpr int SIDES = 2;
  void render(float* const* sides, int frames);
};

/// Plays notes with recordings.
class Sampler : public Voices<SampleVoice> {
 public:
  explicit Sampler(double sampleRate) : Voices(sampleRate), samples_(MAX_SAMPLES) {}

  /// From the main thread, also while it plays. Throws once it is full.
  void add(Sample sample);

 protected:
  bool start(SampleVoice& voice, int pitch, float velocity) override;
  bool cutsOff(const SampleVoice& voice, const SampleVoice& sounding) const override {
    return voice.chokeGroup != 0 && voice.chokeGroup == sounding.chokeGroup;
  }

 private:
  /// Enough for eight levels of touch on every key.
  static constexpr size_t MAX_SAMPLES = 1024;
  /// Never moves or shrinks, so the audio thread can read the first `count_` at any time.
  std::vector<Sample> samples_;
  std::atomic<size_t> count_{0};
  /// How many notes each pitch has played. Only for the audio thread.
  std::array<unsigned, 128> played_{};
};

}  // namespace composer
