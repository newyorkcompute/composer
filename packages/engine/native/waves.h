#pragma once

#include <vector>

namespace composer {

enum class Wave { SINE, SQUARE, SAWTOOTH, TRIANGLE };
constexpr int WAVE_COUNT = 4;

/// The waves of the browser's oscillators. High notes get versions with fewer overtones, because
/// those above half the sample rate would come back as false tones. The tables, and how they are
/// read, follow Chromium's periodic_wave.cc and oscillator_handler.cc, so that both engines sound
/// the same.
/// Copyright 2012 Google Inc. All rights reserved. BSD license, credited in the app.
class Waves {
 public:
  explicit Waves(double sampleRate);

  /// How to play a wave at one pitch.
  struct Tone {
    const float* brighter;
    const float* duller;
    float dullerShare;
    /// Positions in the table per frame.
    double step;
  };
  Tone tone(Wave wave, double hz) const;
  /// The octave that a pitch is in, with fractions, counted from the lowest one with all overtones.
  double octave(double hz) const;
  /// The same as above, for a pitch whose octave is known, which is the slow part.
  Tone tone(Wave wave, double hz, double octave) const;

  /// The wave at `position` in the table, which this moves on by a frame.
  float next(const Tone& tone, double& position) const;

 private:
  double sampleRate_;
  size_t size_;
  int versions_;
  /// For each wave, all its versions, from the brightest on.
  std::vector<float> tables_[WAVE_COUNT];
};

}  // namespace composer
