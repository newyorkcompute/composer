#pragma once

#include <atomic>
#include <vector>

namespace composer {

/// Takes the sound of a microphone from its thread to the engine's as soon as it can. Two devices
/// never agree on how long a second is, so this plays a touch faster or slower to keep just enough
/// sound waiting. It never allocates or locks once it is there.
class LiveInput {
 public:
  explicit LiveInput(double engineRate);

  /// A microphone with this sample rate begins. Nothing may `write` meanwhile.
  void begin(double inputRate);
  /// For the microphone's thread. Both sides can be the same.
  void write(const float* left, const float* right, int frames);
  /// For the audio thread: the next frames at the engine's sample rate, silent if there are none.
  void read(float* left, float* right, int frames);

  /// How long sound waits in here, in frames of the microphone. For the audio thread.
  double waiting() const { return static_cast<double>(written_.load(std::memory_order_acquire)) - at_; }

 private:
  void restart();
  void breakOff();
  void correctSpeed(int frames, double inputRate);
  /// How much is to be left after a read, for the next one that comes early.
  double marginAt(double inputRate) const;
  float sampleAt(int side, double at) const;

  const double engineRate_;
  /// A writer that laps a stalled reader only spoils the sound that is skipped anyway.
  std::vector<std::atomic<float>> sides_[2];

  std::atomic<double> inputRate_{0};
  /// Counts up with each microphone.
  std::atomic<unsigned> begun_{0};
  /// Frames since the start, across all microphones.
  std::atomic<long long> written_{0};
  std::atomic<long long> beganAt_{0};
  /// The most frames that came at once.
  std::atomic<int> largestWrite_{0};

  // Audio thread.
  unsigned known_ = 0;
  bool isRunning_ = false;
  /// Where the next frame comes from.
  double at_ = 0;
  /// For a microphone that has come late before.
  double extraMargin_ = 0;
  /// The least that was left lately.
  double least_ = 0;
  int measuredFrames_ = 0;
  double speed_ = 1;
  float fadeIn_ = 0;
  /// Covers the jump where the sound breaks off.
  float last_[2] = {0, 0};
  float tail_[2] = {0, 0};
  /// How loud each side was lately, and how far they are mixed into one.
  float levels_[2] = {0, 0};
  float mono_ = 0;
};

}  // namespace composer
