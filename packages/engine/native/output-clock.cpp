#include <atomic>
#include <chrono>
#include <thread>
#include <vector>

#include "output.h"

namespace composer {

double nowMs() {
  const auto now = std::chrono::system_clock::now().time_since_epoch();
  return std::chrono::duration<double, std::milli>(now).count();
}

namespace {

class Clock : public Output {
 public:
  Clock(double sampleRate, Render render)
      : thread_([this, sampleRate, render = std::move(render)] { run(sampleRate, render); }) {}

  ~Clock() override {
    isOpen_ = false;
    thread_.join();
  }

 private:
  void run(double sampleRate, const Render& render) {
    constexpr int FRAMES = 512;
    std::vector<float> left(FRAMES), right(FRAMES);
    const auto start = std::chrono::steady_clock::now();
    const double startMs = nowMs();
    for (long long frame = 0; isOpen_; frame += FRAMES) {
      const double elapsedMs = frame * 1000 / sampleRate;
      std::this_thread::sleep_until(
          start + std::chrono::microseconds(static_cast<long long>(elapsedMs * 1000)));
      render(left.data(), right.data(), FRAMES, startMs + elapsedMs);
    }
  }

  std::atomic<bool> isOpen_{true};
  std::thread thread_;
};

}  // namespace

std::unique_ptr<Output> openClock(double sampleRate, Render render) {
  return std::make_unique<Clock>(sampleRate, std::move(render));
}

}  // namespace composer
