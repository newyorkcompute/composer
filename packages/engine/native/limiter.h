#pragma once

#include <vector>

namespace composer {

/// Turns loud peaks down before they arrive, so the output never passes the ceiling. The same
/// steps as LookaheadLimiter in the app, so that both engines and exports sound alike.
class Limiter {
 public:
  explicit Limiter(double sampleRate);

  /// How many frames later the sound comes out.
  int latency() const { return latency_; }

  void process(float* left, float* right, int frames);

 private:
  double nextGain(double neededGain);
  double lowestGainAhead(double neededGain);

  int latency_;
  double releaseStep_;
  std::vector<float> delays_[2];
  /// The gains averaged into the current one, which ramps it down ahead of a peak.
  std::vector<double> recentGains_;
  double recentGainSum_;
  double heldGain_ = 1;
  /// Lowest gain needed within the lookahead: a queue of rising gains, lowest first.
  std::vector<double> queuedGains_;
  std::vector<long long> queuedFrames_;
  long long queueStart_ = 0;
  long long queueEnd_ = 0;
  long long frame_ = 0;
};

}  // namespace composer
