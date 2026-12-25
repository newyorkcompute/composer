#include <algorithm>
#include <cfloat>
#include <cmath>
#include <utility>
#include <vector>

#include "device-sound.h"

namespace composer {

namespace {

/// A filter from the Web Audio specification, so that it sounds as in the browser's engine.
/// https://webaudio.github.io/web-audio-api/#filters-characteristics
struct Biquad {
  double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;

  struct Memory {
    double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  };
  Memory memory[2];

  void process(int side, float* samples, int frames) {
    auto [x1, x2, y1, y2] = memory[side];
    for (int frame = 0; frame < frames; frame += 1) {
      const double x = samples[frame];
      const double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      samples[frame] = static_cast<float>(y);
    }
    // Numbers this small would slow the processor down while the sound dies away.
    if (std::fabs(y1) < FLT_MIN && std::fabs(y2) < FLT_MIN) y1 = y2 = 0;
    memory[side] = {x1, x2, y1, y2};
  }
};

Biquad normalized(double b0, double b1, double b2, double a0, double a1, double a2) {
  return {b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0, {}};
}

/// Where a frequency is on the circle, from 0 to half way round.
double angle(float hz, double sampleRate) {
  const double pi = std::acos(-1.0);
  return pi * std::clamp(2 * hz / sampleRate, 0.0, 1.0);
}

/// Cuts below `hz` if it is a low cut, or else above it.
Biquad cut(bool isLowCut, float hz, float qDb, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double cosine = std::cos(w);
  const double alpha = std::sin(w) / (2 * std::pow(10, qDb / 20.0));
  const double side = isLowCut ? (1 + cosine) / 2 : (1 - cosine) / 2;
  return normalized(side, isLowCut ? -2 * side : 2 * side, side, 1 + alpha, -2 * cosine, 1 - alpha);
}

Biquad peak(float hz, float db, float q, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double cosine = std::cos(w);
  const double alpha = std::sin(w) / (2 * q);
  const double a = std::pow(10, db / 40.0);
  return normalized(
      1 + alpha * a, -2 * cosine, 1 - alpha * a, 1 + alpha / a, -2 * cosine, 1 - alpha / a);
}

/// Lifts or cuts all below `hz` if it is a low shelf, or else all above it.
Biquad shelf(bool isLow, float hz, float db, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double a = std::pow(10, db / 40.0);
  // The formulas of the two mirror each other.
  const double cosine = isLow ? std::cos(w) : -std::cos(w);
  const double slope = 2 * std::sqrt(a) * std::sin(w) / std::sqrt(2.0);
  const double sum = a + 1;
  const double rest = a - 1;
  const double turn = isLow ? 1 : -1;
  return normalized(
      a * (sum - rest * cosine + slope),
      turn * 2 * a * (rest - sum * cosine),
      a * (sum - rest * cosine - slope),
      sum + rest * cosine + slope,
      turn * -2 * (rest + sum * cosine),
      sum + rest * cosine - slope);
}

/// Filters in a row.
class Biquads : public DeviceSound {
 public:
  void continueFrom(const DeviceSound& other) override {
    const auto& filters = static_cast<const Biquads&>(other).filters_;
    for (size_t index = 0; index < filters_.size(); index += 1) {
      std::copy_n(filters[index].memory, 2, filters_[index].memory);
    }
  }

  void process(float* left, float* right, int frames) override {
    for (auto& filter : filters_) {
      filter.process(0, left, frames);
      filter.process(1, right, frames);
    }
  }

 protected:
  Biquads(size_t count, double sampleRate) : sampleRate_(sampleRate), filters_(count) {}

  /// Turns a filter into another, which goes on from the same sound.
  void replace(size_t index, Biquad filter) {
    std::copy_n(filters_[index].memory, 2, filter.memory);
    filters_[index] = filter;
  }

  double sampleRate_;

 private:
  std::vector<Biquad> filters_;
};

class Eq : public Biquads {
 public:
  explicit Eq(double sampleRate) : Biquads(4, sampleRate) {}

  void set(const float* settings) override {
    replace(0, shelf(true, settings[0], settings[1], sampleRate_));
    replace(1, peak(settings[2], settings[3], settings[4], sampleRate_));
    replace(2, peak(settings[5], settings[6], settings[7], sampleRate_));
    replace(3, shelf(false, settings[8], settings[9], sampleRate_));
  }
};

class Filter : public Biquads {
 public:
  explicit Filter(double sampleRate) : Biquads(2, sampleRate) {}

  void set(const float* settings) override {
    replace(0, cut(true, settings[0], settings[1], sampleRate_));
    replace(1, cut(false, settings[2], settings[3], sampleRate_));
  }
};

}  // namespace

std::unique_ptr<DeviceSound> createEq(double sampleRate) { return std::make_unique<Eq>(sampleRate); }

std::unique_ptr<DeviceSound> createFilter(double sampleRate) {
  return std::make_unique<Filter>(sampleRate);
}

}  // namespace composer
