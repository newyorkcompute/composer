#include "sampler.h"

#include <algorithm>
#include <stdexcept>
#include <utility>

namespace composer {

void SampleVoice::render(float* const* sides, int frames) {
  const auto& left = audio->sides.front();
  const auto& right = audio->sides.back();
  const size_t last = left.size() - 1;
  for (int frame = 0; frame < frames; frame += 1) {
    if (hasEnded()) {
      for (int side = 0; side < SIDES; side += 1) std::fill(sides[side] + frame, sides[side] + frames, 0.f);
      return;
    }
    const auto index = static_cast<size_t>(position);
    const size_t next = std::min(index + 1, last);
    const auto share = static_cast<float>(position - static_cast<double>(index));
    sides[0][frame] = (left[index] + (left[next] - left[index]) * share) * level;
    sides[1][frame] = (right[index] + (right[next] - right[index]) * share) * level;
    position += rate;
  }
}

void Sampler::add(Sample sample) {
  const size_t count = count_.load(std::memory_order_relaxed);
  if (count == MAX_SAMPLES) throw std::runtime_error("too many samples");
  samples_[count] = std::move(sample);
  count_.store(count + 1, std::memory_order_release);
}

bool Sampler::start(SampleVoice& voice, int pitch, float velocity) {
  const auto end = samples_.begin() + static_cast<std::ptrdiff_t>(count_.load(std::memory_order_acquire));
  const auto fits = [&](const Sample& sample) {
    return sample.pitch == pitch && velocity >= sample.minVelocity && velocity < sample.maxVelocity;
  };
  const auto takes = std::count_if(samples_.begin(), end, fits);
  if (takes == 0) return false;
  auto turn = played_[static_cast<size_t>(pitch)]++ % static_cast<unsigned>(takes);
  const auto sample = std::find_if(samples_.begin(), end, [&](const Sample& other) {
    return fits(other) && turn-- == 0;
  });
  voice = {sample->audio.get(), sample->rate, sample->level * velocity, sample->releaseSeconds, sample->chokeGroup, 0};
  return true;
}

}  // namespace composer
