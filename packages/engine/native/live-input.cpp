#include "live-input.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace composer {

namespace {

/// Over a second of sound, at the highest sample rates that microphones have.
constexpr size_t CAPACITY = size_t{1} << 18;
constexpr double JITTER_SECONDS = 0.0005;
constexpr double MAX_MARGIN_SECONDS = 0.03;
/// More than this over what is needed is skipped, since playing faster would take seconds.
constexpr double MAX_EXCESS_SECONDS = 0.005;
constexpr double MEASURE_SECONDS = 0.25;
/// Five cents, which nobody hears.
constexpr double MAX_CORRECTION = 0.003;
constexpr double FADE_SECONDS = 0.003;
/// The cubic curve between two frames needs one more on either side.
constexpr double NEIGHBORS = 2;
/// -40 dB, as for a recording: one input of two that is this much quieter has nothing plugged in.
constexpr float EMPTY_SIDE_LEVEL = 0.01f;
/// Below this there is only noise to compare.
constexpr float QUIET_LEVEL = 0.003f;
constexpr double LEVEL_SECONDS = 1;

}  // namespace

LiveInput::LiveInput(double engineRate)
    : engineRate_(engineRate), sides_{std::vector<std::atomic<float>>(CAPACITY), std::vector<std::atomic<float>>(CAPACITY)} {}

void LiveInput::begin(double inputRate) {
  inputRate_.store(inputRate, std::memory_order_relaxed);
  largestWrite_.store(0, std::memory_order_relaxed);
  beganAt_.store(written_.load(std::memory_order_relaxed), std::memory_order_relaxed);
  begun_.fetch_add(1, std::memory_order_release);
}

void LiveInput::write(const float* left, const float* right, int frames) {
  const long long start = written_.load(std::memory_order_relaxed);
  const float* from[2] = {left, right};
  for (int side = 0; side < 2; side += 1) {
    for (int frame = 0; frame < frames; frame += 1) {
      sides_[side][static_cast<size_t>(start + frame) % CAPACITY].store(
          from[side][frame], std::memory_order_relaxed);
    }
  }
  if (frames > largestWrite_.load(std::memory_order_relaxed)) {
    largestWrite_.store(frames, std::memory_order_relaxed);
  }
  written_.store(start + frames, std::memory_order_release);
}

float LiveInput::sampleAt(int side, double at) const {
  const double whole = std::floor(at);
  const auto t = static_cast<float>(at - whole);
  const auto frame = static_cast<long long>(whole);
  const auto sample = [&](long long offset) {
    return sides_[side][static_cast<size_t>(std::max(0LL, frame + offset)) % CAPACITY].load(
        std::memory_order_relaxed);
  };
  const float before = sample(-1), from = sample(0), to = sample(1), after = sample(2);
  const float slope = (to - before) / 2;
  const float a = (after - before) / 2 + 1.5f * (from - to);
  const float b = to - from - slope - a;
  return ((a * t + b) * t + slope) * t + from;
}

/// Sound comes in pieces, and as the clocks drift, one comes just after a read that it came before
/// until then.
double LiveInput::marginAt(double inputRate) const {
  return largestWrite_.load(std::memory_order_relaxed) + JITTER_SECONDS * inputRate + extraMargin_;
}

void LiveInput::restart() {
  isRunning_ = true;
  least_ = std::numeric_limits<double>::infinity();
  measuredFrames_ = 0;
  speed_ = 1;
  fadeIn_ = 0;
}

/// What was heard last dies away, so that it doesn't click.
void LiveInput::breakOff() {
  isRunning_ = false;
  for (int side = 0; side < 2; side += 1) tail_[side] = last_[side];
}

void LiveInput::correctSpeed(int frames, double inputRate) {
  least_ = std::min(least_, waiting() - NEIGHBORS);
  measuredFrames_ += frames;
  if (measuredFrames_ < MEASURE_SECONDS * engineRate_) return;
  const double margin = marginAt(inputRate);
  if (least_ > margin + largestWrite_.load(std::memory_order_relaxed) + MAX_EXCESS_SECONDS * inputRate) {
    breakOff();
    return;
  }
  // What is too much is gone after a second.
  speed_ = 1 + std::clamp((least_ - margin) / inputRate, -MAX_CORRECTION, MAX_CORRECTION);
  least_ = std::numeric_limits<double>::infinity();
  measuredFrames_ = 0;
}

void LiveInput::read(float* left, float* right, int frames) {
  const unsigned begun = begun_.load(std::memory_order_acquire);
  if (begun == 0) {
    std::fill_n(left, frames, 0.f);
    std::fill_n(right, frames, 0.f);
    return;
  }
  const double inputRate = inputRate_.load(std::memory_order_relaxed);
  if (begun != known_) {
    known_ = begun;
    extraMargin_ = 0;
    mono_ = levels_[0] = levels_[1] = 0;
    at_ = static_cast<double>(beganAt_.load(std::memory_order_relaxed));
    breakOff();
  }

  const double step = inputRate / engineRate_;
  const double margin = marginAt(inputRate);
  const double needed = frames * step * (1 + MAX_CORRECTION) + NEIGHBORS;
  if (isRunning_ && waiting() < needed) {
    // It came later than ever before, so from now on more has to wait.
    extraMargin_ = std::min(extraMargin_ + margin, MAX_MARGIN_SECONDS * inputRate);
    breakOff();
  } else if (waiting() > CAPACITY / 2) {
    // Nobody has read for long.
    breakOff();
  }
  if (!isRunning_) {
    const auto written = static_cast<double>(written_.load(std::memory_order_acquire));
    const double start = written - needed - marginAt(inputRate);
    // Never the same sound twice.
    if (start >= at_) {
      at_ = start;
      restart();
    }
  }

  const auto fade = static_cast<float>(1 / (FADE_SECONDS * engineRate_));
  const auto fall = static_cast<float>(std::exp(-1 / (LEVEL_SECONDS * engineRate_)));
  float* to[2] = {left, right};
  for (int frame = 0; frame < frames; frame += 1) {
    float sides[2] = {0, 0};
    if (isRunning_) {
      fadeIn_ = std::min(1.f, fadeIn_ + fade);
      for (int side = 0; side < 2; side += 1) {
        sides[side] = sampleAt(side, at_);
        levels_[side] = std::max(std::fabs(sides[side]), levels_[side] * fall);
      }
      at_ += step * speed_;
      const auto [quiet, loud] = std::minmax(levels_[0], levels_[1]);
      if (loud > QUIET_LEVEL) {
        mono_ = std::clamp(mono_ + (quiet < loud * EMPTY_SIDE_LEVEL ? fade : -fade), 0.f, 1.f);
      }
    }
    for (int side = 0; side < 2; side += 1) {
      tail_[side] *= 1 - fade;
      last_[side] = (sides[side] + mono_ * sides[1 - side]) * fadeIn_ + tail_[side];
      to[side][frame] = last_[side];
    }
  }
  if (isRunning_) correctSpeed(frames, inputRate);
}

}  // namespace composer
