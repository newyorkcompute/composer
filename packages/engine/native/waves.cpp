#include "waves.h"

#include <algorithm>
#include <cmath>
#include <complex>

#include "fft.h"

namespace composer {

namespace {

constexpr int VERSIONS_PER_OCTAVE = 3;
/// Steps this big, in positions per frame, need less care between two positions.
constexpr double LINEAR_FROM_STEP = 0.3;
constexpr double PARABOLA_FROM_STEP = 0.16;

size_t tableSize(double sampleRate) {
  if (sampleRate <= 24000) return 2048;
  return sampleRate <= 88200 ? 4096 : 16384;
}

/// How loud an overtone is, counting the note itself as the first.
double overtone(Wave wave, size_t number) {
  const double part = 2 / (static_cast<double>(number) * std::acos(-1.0));
  const bool isOdd = number % 2 == 1;
  switch (wave) {
    case Wave::SINE: return number == 1 ? 1 : 0;
    case Wave::SQUARE: return isOdd ? 2 * part : 0;
    case Wave::SAWTOOTH: return isOdd ? part : -part;
    case Wave::TRIANGLE: return isOdd ? (number % 4 == 1 ? 2 : -2) * part * part : 0;
  }
  return 0;
}

/// Between the samples of a table that goes round, along a curve through the ones nearby.
float read(const float* table, size_t size, double position, double step) {
  const size_t mask = size - 1;
  const auto index = static_cast<size_t>(position);
  const auto at = [&](size_t offset) { return table[(index + offset) & mask]; };
  const auto t = static_cast<float>(position - static_cast<double>(index));
  if (step >= LINEAR_FROM_STEP) return (1 - t) * at(0) + t * at(1);
  if (step >= PARABOLA_FROM_STEP) {
    return at(size - 1) * t * (t - 1) / 2 + at(0) * (1 - t * t) + at(1) * t * (t + 1) / 2;
  }
  return at(size - 2) * (t * (t * t - 1) * (t - 2)) / 24 -
         at(size - 1) * (t * (t - 1) * (t * t - 4)) / 6 +
         at(0) * ((t * t - 1) * (t * t - 4)) / 4 -
         at(1) * (t * (t + 1) * (t * t - 4)) / 6 +
         at(2) * (t * (t * t - 1) * (t + 2)) / 24;
}

}  // namespace

Waves::Waves(double sampleRate)
    : sampleRate_(sampleRate),
      size_(tableSize(sampleRate)),
      versions_(static_cast<int>(std::lround(VERSIONS_PER_OCTAVE * std::log2(size_)))) {
  const Fft fft(size_);
  std::vector<Fft::Number> numbers(size_);
  for (int wave = 0; wave < WAVE_COUNT; wave += 1) {
    auto& table = tables_[wave];
    table.reserve(size_ * versions_);
    float loudest = 0;
    for (int version = 0; version < versions_; version += 1) {
      const double kept = std::exp2(-static_cast<double>(version) / VERSIONS_PER_OCTAVE);
      const auto overtones = static_cast<size_t>(kept * static_cast<double>(size_ / 2));
      std::fill(numbers.begin(), numbers.end(), Fft::Number());
      for (size_t number = 1; number <= std::min(overtones, size_ / 2 - 1); number += 1) {
        numbers[number] = {0, -static_cast<float>(overtone(static_cast<Wave>(wave), number))};
      }
      fft.backward(numbers.data());
      for (const auto& number : numbers) {
        if (version == 0) loudest = std::max(loudest, std::fabs(number.real()));
        table.push_back(number.real());
      }
    }
    for (auto& sample : table) sample /= loudest;
  }
}

double Waves::octave(double hz) const {
  return std::log2(hz * static_cast<double>(size_) / sampleRate_);
}

Waves::Tone Waves::tone(Wave wave, double hz) const { return tone(wave, hz, octave(hz)); }

Waves::Tone Waves::tone(Wave wave, double hz, double octave) const {
  const double version =
      std::clamp(1 + octave * VERSIONS_PER_OCTAVE, 0.0, static_cast<double>(versions_ - 1));
  const int brighter = static_cast<int>(version);
  const int duller = std::min(brighter + 1, versions_ - 1);
  const float* tables = tables_[static_cast<int>(wave)].data();
  return {
      tables + brighter * size_,
      tables + duller * size_,
      static_cast<float>(version - brighter),
      std::min(hz, sampleRate_ / 2) * static_cast<double>(size_) / sampleRate_,
  };
}

float Waves::next(const Tone& tone, double& position) const {
  const float bright = read(tone.brighter, size_, position, tone.step);
  const float dull = read(tone.duller, size_, position, tone.step);
  position += tone.step;
  if (position >= static_cast<double>(size_)) position -= static_cast<double>(size_);
  return bright + (dull - bright) * tone.dullerShare;
}

}  // namespace composer
