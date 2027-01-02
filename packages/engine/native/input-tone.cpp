#include <atomic>
#include <chrono>
#include <cmath>
#include <thread>
#include <vector>

#include "input.h"

namespace composer {

namespace {

/// As from a microphone with a sample rate of its own, plugged into the left of two inputs.
class Tone : public Input {
 public:
  explicit Tone(LiveInput& to) : to_(to) {
    to_.begin(SAMPLE_RATE);
    thread_ = std::thread([this] { run(); });
  }

  ~Tone() override {
    isRunning_ = false;
    thread_.join();
  }

 private:
  static constexpr double SAMPLE_RATE = 44100;
  static constexpr int FRAMES = 128;
  static constexpr double FREQUENCY = 441;
  static constexpr float LEVEL = 0.25f;

  void run() {
    const double turn = 2 * std::acos(-1.0) * FREQUENCY / SAMPLE_RATE;
    std::vector<float> left(FRAMES), right(FRAMES);
    const auto start = std::chrono::steady_clock::now();
    for (long long frame = 0; isRunning_; frame += FRAMES) {
      for (int index = 0; index < FRAMES; index += 1) {
        left[static_cast<size_t>(index)] = LEVEL * static_cast<float>(std::sin(turn * static_cast<double>(frame + index)));
      }
      const double seconds = static_cast<double>(frame + FRAMES) / SAMPLE_RATE;
      std::this_thread::sleep_until(start + std::chrono::microseconds(static_cast<long long>(seconds * 1e6)));
      to_.write(left.data(), right.data(), FRAMES);
    }
  }

  LiveInput& to_;
  std::atomic<bool> isRunning_{true};
  std::thread thread_;
};

}  // namespace

std::unique_ptr<Input> openTone(LiveInput& to) { return std::make_unique<Tone>(to); }

}  // namespace composer
