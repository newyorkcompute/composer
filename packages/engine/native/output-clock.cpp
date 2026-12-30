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
  Clock(double sampleRate, Render render) : sampleRate_(sampleRate), render_(std::move(render)) {}

  ~Clock() override { stop(); }

  void start() override {
    isRunning_ = true;
    thread_ = std::thread([this] { run(); });
  }

  void stop() override {
    isRunning_ = false;
    if (thread_.joinable()) thread_.join();
  }

 private:
  void run() {
    constexpr int FRAMES = 512;
    std::vector<float> left(FRAMES), right(FRAMES);
    const auto start = std::chrono::steady_clock::now();
    const double startMs = nowMs();
    for (long long frame = 0; isRunning_; frame += FRAMES) {
      const double elapsedMs = frame * 1000 / sampleRate_;
      std::this_thread::sleep_until(
          start + std::chrono::microseconds(static_cast<long long>(elapsedMs * 1000)));
      render_(left.data(), right.data(), FRAMES, startMs + elapsedMs);
    }
  }

  const double sampleRate_;
  const Render render_;
  std::atomic<bool> isRunning_{false};
  std::thread thread_;
};

}  // namespace

std::unique_ptr<Output> openClock(double sampleRate, Render render) {
  return std::make_unique<Clock>(sampleRate, std::move(render));
}

}  // namespace composer
