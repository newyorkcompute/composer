#pragma once

#include <functional>
#include <memory>
#include <string>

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
  /// Play through the device with this name from now on, as the browser's engine calls it. Without
  /// a name, or a device that has it, that is the one chosen in the computer's own settings.
  virtual void choose(const std::string&) {}
  /// Play sound sooner after it is made, which costs more, for someone who hears themselves.
  virtual void hurry(bool) {}
  /// Whether it plays from the computer's own speakers.
  virtual bool isBuiltIn() { return false; }
};

/// The computer's current output device, until another is chosen. With `isMuted` it runs the same
/// but plays silence.
std::unique_ptr<Output> openSpeakers(double sampleRate, bool isMuted, Render render);

/// Keeps time without a device, for tests.
std::unique_ptr<Output> openClock(double sampleRate, Render render);

double nowMs();

}  // namespace composer
