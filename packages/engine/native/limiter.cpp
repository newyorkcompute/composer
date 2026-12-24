#include "limiter.h"

#include <algorithm>
#include <cmath>

namespace composer {

namespace {
const double CEILING = std::pow(10, -0.3 / 20);
constexpr double LOOKAHEAD_SECONDS = 0.005;
constexpr double RELEASE_SECONDS = 0.2;
}  // namespace

Limiter::Limiter(double sampleRate)
    : latency_(static_cast<int>(std::lround(LOOKAHEAD_SECONDS * sampleRate))),
      releaseStep_(1 - std::exp(-1 / (RELEASE_SECONDS * sampleRate))),
      recentGains_(latency_ + 1, 1.0),
      recentGainSum_(latency_ + 1),
      queuedGains_(latency_ + 2),
      queuedFrames_(latency_ + 2) {
  for (auto& delay : delays_) delay.resize(latency_);
}

void Limiter::process(float* left, float* right, int frames) {
  float* sides[2] = {left, right};
  for (int index = 0; index < frames; index += 1) {
    const double peak = std::max(std::fabs(left[index]), std::fabs(right[index]));
    const double gain = nextGain(peak > CEILING ? CEILING / peak : 1);
    const auto delayIndex = frame_ % latency_;
    for (int side = 0; side < 2; side += 1) {
      const float delayed = delays_[side][delayIndex];
      delays_[side][delayIndex] = sides[side][index];
      sides[side][index] = static_cast<float>(delayed * gain);
    }
    frame_ += 1;
  }
}

double Limiter::nextGain(double neededGain) {
  const double lowestGain = lowestGainAhead(neededGain);
  const double released = heldGain_ + (1 - heldGain_) * releaseStep_;
  // Land on exactly 1, so audio after a loud part is untouched again.
  heldGain_ = std::min(lowestGain, released > 0.99999 ? 1 : released);

  auto& oldest = recentGains_[frame_ % recentGains_.size()];
  recentGainSum_ += heldGain_ - oldest;
  oldest = heldGain_;
  return recentGainSum_ / recentGains_.size();
}

double Limiter::lowestGainAhead(double neededGain) {
  const auto size = static_cast<long long>(queuedGains_.size());
  while (queueEnd_ > queueStart_ && queuedGains_[(queueEnd_ - 1) % size] >= neededGain) {
    queueEnd_ -= 1;
  }
  queuedGains_[queueEnd_ % size] = neededGain;
  queuedFrames_[queueEnd_ % size] = frame_;
  queueEnd_ += 1;
  if (queuedFrames_[queueStart_ % size] < frame_ - latency_) queueStart_ += 1;
  return queuedGains_[queueStart_ % size];
}

}  // namespace composer
