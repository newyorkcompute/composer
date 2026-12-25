#include "sampler.h"

#include <algorithm>
#include <stdexcept>
#include <utility>

namespace composer {

void SampleVoice::render(float* samples, int frames) {
  const auto& recording = audio->sides.front();
  for (int frame = 0; frame < frames; frame += 1) {
    if (hasEnded()) {
      std::fill(samples + frame, samples + frames, 0.f);
      return;
    }
    const auto index = static_cast<size_t>(position);
    const float here = recording[index];
    const float next = recording[std::min(index + 1, recording.size() - 1)];
    const auto share = static_cast<float>(position - static_cast<double>(index));
    samples[frame] = (here + (next - here) * share) * level;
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
  const auto sample = std::find_if(samples_.begin(), end, [&](const Sample& other) {
    return other.pitch == pitch && velocity >= other.minVelocity && velocity < other.maxVelocity;
  });
  if (sample == end) return false;
  voice = {sample->audio.get(), sample->rate, sample->level * velocity, sample->releaseSeconds, 0};
  return true;
}

}  // namespace composer
