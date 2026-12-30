#pragma once

#include <functional>
#include <memory>

namespace composer {

/// Fills both sides. `heardAtMs` is when the first frame is heard, in milliseconds since 1970.
using Render = std::function<void(float* left, float* right, int frames, double heardAtMs)>;

/// Something that keeps asking for sound between `start` and `stop`.
class Output {
 public:
  virtual ~Output() = default;
  virtual void start() = 0;
  /// Returns once the last sound has been asked for.
  virtual void stop() = 0;
  /// Look up what may have changed, such as the delay of newly connected headphones.
  virtual void refresh() {}
};

/// The computer's current output device. With `isMuted` it runs the same but plays silence.
std::unique_ptr<Output> openSpeakers(double sampleRate, bool isMuted, Render render);

/// Keeps time without a device, for tests.
std::unique_ptr<Output> openClock(double sampleRate, Render render);

double nowMs();

}  // namespace composer
