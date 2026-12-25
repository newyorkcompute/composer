#include "biquad.h"

#include <algorithm>
#include <cfloat>
#include <cmath>

namespace composer {

namespace {

Biquad normalized(double b0, double b1, double b2, double a0, double a1, double a2) {
  return {b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0};
}

/// Where a frequency is on the circle, from 0 to half way round.
double angle(float hz, double sampleRate) {
  const double pi = std::acos(-1.0);
  return pi * std::clamp(2 * hz / sampleRate, 0.0, 1.0);
}

}  // namespace

void Biquad::Memory::clean() {
  if (std::fabs(y1) < FLT_MIN && std::fabs(y2) < FLT_MIN) y1 = y2 = 0;
}

void Biquad::process(Memory& memory, float* samples, int frames) const {
  // A copy, which the compiler can keep at hand.
  Memory now = memory;
  for (int frame = 0; frame < frames; frame += 1) samples[frame] = next(now, samples[frame]);
  now.clean();
  memory = now;
}

Biquad Biquad::cut(bool isLowCut, float hz, float qDb, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double cosine = std::cos(w);
  const double alpha = std::sin(w) / (2 * std::pow(10, qDb / 20.0));
  const double side = isLowCut ? (1 + cosine) / 2 : (1 - cosine) / 2;
  return normalized(side, isLowCut ? -2 * side : 2 * side, side, 1 + alpha, -2 * cosine, 1 - alpha);
}

Biquad Biquad::peak(float hz, float db, float q, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double cosine = std::cos(w);
  const double alpha = std::sin(w) / (2 * q);
  const double a = std::pow(10, db / 40.0);
  return normalized(
      1 + alpha * a, -2 * cosine, 1 - alpha * a, 1 + alpha / a, -2 * cosine, 1 - alpha / a);
}

Biquad Biquad::shelf(bool isLow, float hz, float db, double sampleRate) {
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

Biquad Biquad::bandPass(float hz, float q, double sampleRate) {
  const double w = angle(hz, sampleRate);
  const double alpha = std::sin(w) / (2 * q);
  return normalized(alpha, 0, -alpha, 1 + alpha, -2 * std::cos(w), 1 - alpha);
}

}  // namespace composer
