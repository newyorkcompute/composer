#include <algorithm>
#include <cmath>
#include <vector>

#include "device-sound.h"
#include "dry-wet.h"

namespace composer {

namespace {

/// As in the browser's engine.
constexpr double MAX_DELAY_SECONDS = 6;

class Delay : public DeviceSound {
 public:
  explicit Delay(double frames)
      : wholeFrames_(static_cast<size_t>(frames)),
        share_(static_cast<float>(frames - std::floor(frames))) {
    for (auto& side : line_) side.resize(wholeFrames_ + 2);
  }

  void continueFrom(const DeviceSound& other) override {
    const auto& known = static_cast<const Delay&>(other);
    const size_t size = line_[0].size();
    const size_t knownSize = known.line_[0].size();
    const size_t kept = std::min(size, knownSize);
    // The newest sound goes to the end of the line, in up to two pieces.
    const size_t newer = std::min(kept, known.next_);
    const size_t older = kept - newer;
    for (int side = 0; side < 2; side += 1) {
      const float* from = known.line_[side].data();
      float* end = line_[side].data() + size;
      std::copy_n(from + known.next_ - newer, newer, end - newer);
      std::copy_n(from + knownSize - older, older, end - kept);
    }
    next_ = 0;
  }

  void set(const float* settings) override {
    feedback_ = std::clamp(settings[1], 0.f, 1.f);
    mix_ = DryWet(settings[2]);
  }

  void process(float* left, float* right, int frames, const Sidechain&) override {
    const size_t size = line_[0].size();
    for (int frame = 0; frame < frames; frame += 1) {
      const size_t later = (next_ + size - wholeFrames_) % size;
      const size_t earlier = (later + size - 1) % size;
      for (int side = 0; side < 2; side += 1) {
        auto& line = line_[side];
        float& sample = side == 0 ? left[frame] : right[frame];
        const float echo = line[later] + share_ * (line[earlier] - line[later]);
        const float next = sample + feedback_ * echo;
        // Numbers this small would slow the processor down while the echoes die away.
        line[next_] = std::fabs(next) < 1e-20f ? 0 : next;
        sample = mix_.dry * sample + mix_.wet * echo;
      }
      next_ = (next_ + 1) % size;
    }
  }

 private:
  float feedback_ = 0;
  DryWet mix_{0};
  /// How far back the echo is: whole frames, and a share of one more.
  size_t wholeFrames_;
  float share_;
  std::vector<float> line_[2];
  size_t next_ = 0;
};

}  // namespace

std::unique_ptr<DeviceSound> createDelay(const Device& device, double sampleRate, double framesPerBeat) {
  const double frames = std::clamp(device.settings[0].base * framesPerBeat, 1.0, MAX_DELAY_SECONDS * sampleRate);
  return std::make_unique<Delay>(frames);
}

}  // namespace composer
