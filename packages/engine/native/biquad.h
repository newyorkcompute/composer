#pragma once

namespace composer {

/// A filter from the Web Audio specification, so that it sounds as in the browser's engine.
/// https://webaudio.github.io/web-audio-api/#filters-characteristics
struct Biquad {
  double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;

  /// What it needs to know of the sound so far.
  struct Memory {
    double x1 = 0, x2 = 0, y1 = 0, y2 = 0;

    /// Numbers too small to hear would slow the processor down while the sound dies away.
    void clean();
  };

  /// Cuts below `hz` if it is a low cut, or else above it.
  static Biquad cut(bool isLowCut, float hz, float qDb, double sampleRate);
  static Biquad peak(float hz, float db, float q, double sampleRate);
  /// Lifts or cuts all below `hz` if it is a low shelf, or else all above it.
  static Biquad shelf(bool isLow, float hz, float db, double sampleRate);
  /// Keeps what is near `hz`.
  static Biquad bandPass(float hz, float q, double sampleRate);

  float next(Memory& memory, float sample) const {
    auto& [x1, x2, y1, y2] = memory;
    const double x = sample;
    const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return static_cast<float>(y);
  }

  void process(Memory& memory, float* samples, int frames) const;
};

}  // namespace composer
