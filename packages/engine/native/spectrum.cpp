#include "spectrum.h"

#include <algorithm>
#include <cmath>

namespace composer {

namespace {
/// Fine enough to tell low notes apart. Same as the app's.
constexpr size_t FREQUENCIES = 4096;
constexpr size_t SIZE = 2 * FREQUENCIES;
constexpr float SMOOTHING = 0.8f;
}  // namespace

Spectrum::Spectrum() : newest_(SIZE), fft_(SIZE), window_(SIZE), smooth_(FREQUENCIES) {
  // Blackman's, as the browser has it.
  const double turn = 4 * std::acos(0.0) / SIZE;
  for (size_t index = 0; index < SIZE; index += 1) {
    const double at = turn * static_cast<double>(index);
    window_[index] = static_cast<float>(0.42 - 0.5 * std::cos(at) + 0.08 * std::cos(2 * at));
  }
}

void Spectrum::record(long long clock, const float* left, const float* right, int frames) {
  if (clock < end_.load(std::memory_order_relaxed)) return;
  for (int frame = 0; frame < frames; frame += 1) {
    const auto index = static_cast<size_t>(clock + frame) % SIZE;
    newest_[index].store((left[frame] + right[frame]) / 2, std::memory_order_relaxed);
  }
  end_.store(clock + frames, std::memory_order_release);
}

std::vector<char> Spectrum::read() {
  const auto start = static_cast<size_t>(end_.load(std::memory_order_acquire));
  std::vector<Fft::Number> numbers(SIZE);
  for (size_t index = 0; index < SIZE; index += 1) {
    numbers[index] = newest_[(start + index) % SIZE].load(std::memory_order_relaxed) * window_[index];
  }
  fft_.forward(numbers.data());

  std::vector<char> levels(FREQUENCIES);
  for (size_t index = 0; index < FREQUENCIES; index += 1) {
    const float level = std::abs(numbers[index]) / SIZE;
    smooth_[index] = SMOOTHING * smooth_[index] + (1 - SMOOTHING) * level;
    // Silence is minus infinity, which the limits take care of.
    const float halfDecibels = std::clamp(-40 * std::log10(smooth_[index]), 0.f, 255.f);
    levels[index] = static_cast<char>(static_cast<unsigned char>(std::lround(halfDecibels)));
  }
  return levels;
}

}  // namespace composer
