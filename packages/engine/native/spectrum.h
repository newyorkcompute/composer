#pragma once

#include <atomic>
#include <vector>

#include "fft.h"

namespace composer {

/// How loud each frequency is in the newest stretch of a device's sound, as the browser's analyser
/// tells it. The audio thread records, and the control thread reads.
class Spectrum {
 public:
  Spectrum();

  /// Two versions of the song may run the device in one block. The first of them counts.
  void record(long long clock, const float* left, const float* right, int frames);

  /// The level of each frequency from 0 Hz to half the sample rate, in half decibels below full.
  /// The last value stands for all that is quieter.
  std::vector<char> read();

 private:
  std::vector<std::atomic<float>> newest_;
  std::atomic<long long> end_{0};

  // Control thread.
  Fft fft_;
  std::vector<float> window_;
  /// Moves toward the newest levels with each read, so that the picture doesn't flicker.
  std::vector<float> smooth_;
};

}  // namespace composer
