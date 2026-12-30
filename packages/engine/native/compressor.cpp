#include <algorithm>
#include <cmath>
#include <tuple>
#include <utility>
#include <vector>

#include "device-sound.h"

namespace composer {

namespace {

// This follows the compressor of Chromium, which the browser's engine uses, so that songs sound
// the same: its curve, its timing and its numbers. Chromium's is Copyright (C) 2011, Google Inc.,
// under a BSD license.

constexpr double LOOKAHEAD_SECONDS = 0.006;
/// How often the speed of the gain is worked out anew.
constexpr int STEP_FRAMES = 32;
/// The curve gets back from strong compression this fast, whatever the release.
constexpr double CURVE_RELEASE_SECONDS = 0.0025;
const double HALF_PI = std::acos(0.0);

double toDb(double level) { return level > 0 ? 20 * std::log10(level) : -1000; }
double fromDb(double db) { return std::pow(10, db / 20); }

/// How loud sound comes out, by how loud it goes in. Straight up to the threshold, then bending
/// through the knee, then rising by the ratio.
class Curve {
 public:
  Curve(double thresholdDb, double kneeDb, double ratio)
      : threshold_(fromDb(thresholdDb)),
        slope_(1 / ratio),
        kneeEndDb_(thresholdDb + kneeDb),
        kneeEnd_(fromDb(kneeEndDb_)) {
    // Find the bend that reaches the slope of the ratio at the end of the knee.
    double least = 0.1;
    double most = 10000;
    bend_ = 5;
    for (int step = 0; step < 15; step += 1) {
      (slopeInKnee(kneeEnd_) < slope_ ? most : least) = bend_;
      bend_ = std::sqrt(least * most);
    }
    kneeEndOutputDb_ = toDb(inKnee(kneeEnd_));
  }

  double at(double level) const {
    if (level < kneeEnd_) return inKnee(level);
    return fromDb(kneeEndOutputDb_ + slope_ * (toDb(level) - kneeEndDb_));
  }

 private:
  double inKnee(double level) const {
    if (level < threshold_) return level;
    return threshold_ + (1 - std::exp(-bend_ * (level - threshold_))) / bend_;
  }

  double slopeInKnee(double level) const {
    if (level < threshold_) return 1;
    const double next = level * 1.001;
    return (toDb(inKnee(next)) - toDb(inKnee(level))) / (toDb(next) - toDb(level));
  }

  double threshold_;
  double slope_;
  double kneeEndDb_;
  double kneeEnd_;
  double kneeEndOutputDb_ = 0;
  double bend_ = 0;
};

class Compressor : public DeviceSound {
 public:
  explicit Compressor(double sampleRate)
      : sampleRate_(sampleRate),
        curveReleaseFrames_(CURVE_RELEASE_SECONDS * sampleRate) {
    for (auto& side : state_.waiting) side.resize(static_cast<size_t>(LOOKAHEAD_SECONDS * sampleRate));
  }

  void continueFrom(const DeviceSound& other) override {
    // The same size at any setting, so nothing is allocated.
    state_ = static_cast<const Compressor&>(other).state_;
  }

  void set(const float* settings) override {
    const auto [thresholdDb, ratio, attack, release, kneeDb] =
        std::tie(settings[0], settings[1], settings[2], settings[3], settings[4]);
    curve_ = Curve(thresholdDb, kneeDb, ratio);
    makeUp_ = std::pow(1 / curve_.at(1), 0.6);
    attackFrames_ = std::max(0.001, static_cast<double>(attack)) * sampleRate_;
    releaseFrames_ = release * sampleRate_;
  }

  int framesPerSet() const override { return BROWSER_BLOCK_FRAMES; }

  void process(float* left, float* right, int frames, const Sidechain&) override {
    auto& [waiting, next, frame, level, gain, target, rate, deepestDb] = state_;
    for (int index = 0; index < frames; index += 1) {
      if (frame == 0) {
        target = std::asin(level) / HALF_PI;
        rate = nextRate();
      }
      frame = (frame + 1) % STEP_FRAMES;

      const double input = std::max(std::fabs(left[index]), std::fabs(right[index]));
      const double wanted = input <= 0.0001 ? 1 : curve_.at(input) / input;
      if (wanted > level) {
        const double dbPerFrame = std::max(2.0, -toDb(wanted)) / curveReleaseFrames_;
        level += (wanted - level) * (fromDb(dbPerFrame) - 1);
      } else {
        level = wanted;
      }
      level = std::min(1.0, level);

      // Below 1 it is a share of the way down, and above 1 a factor on the way up.
      gain = rate < 1 ? gain + (target - gain) * rate : std::min(1.0, gain * rate);
      const auto total = static_cast<float>(makeUp_ * std::sin(HALF_PI * gain));
      std::swap(waiting[0][next], left[index]);
      std::swap(waiting[1][next], right[index]);
      left[index] *= total;
      right[index] *= total;
      next = (next + 1) % waiting[0].size();
    }
  }

 private:
  struct State {
    std::vector<float> waiting[2];
    size_t next = 0;
    int frame = 0;
    /// The gain that the curve asks for, smoothed.
    double level = 0;
    /// The gain in use, which follows it at the speed of the attack and the release.
    double gain = 1;
    double target = 0;
    double rate = 0;
    /// How far the gain had to go down since it last went up, or -1.
    double deepestDb = -1;
  };

  double nextRate() {
    const double gapDb = state_.target > 0 ? toDb(state_.gain / state_.target) : 1;
    if (state_.target > state_.gain) {
      state_.deepestDb = -1;
      return fromDb(5 / releaseFramesAt(std::clamp(gapDb, -12.0, 0.0)));
    }
    state_.deepestDb = std::max(state_.deepestDb, gapDb);
    return 1 - std::pow(0.25 / std::max(0.5, state_.deepestDb), 1 / attackFrames_);
  }

  /// The release is slower the closer the gain is to where it is going. A smooth curve through
  /// four zones, each a share of the release.
  double releaseFramesAt(double gapDb) const {
    constexpr double y1 = 0.09, y2 = 0.16, y3 = 0.42, y4 = 0.98;
    constexpr double a = 0.9999999999999998 * y1 + 1.8432219684323923e-16 * y2 -
                         1.9373394351676423e-16 * y3 + 8.824516011816245e-18 * y4;
    constexpr double b = -1.5788320352845888 * y1 + 2.3305837032074286 * y2 -
                         0.9141194204840429 * y3 + 0.1623677525612032 * y4;
    constexpr double c = 0.5334142869106424 * y1 - 1.272736789213631 * y2 +
                         0.9258856042207512 * y3 - 0.18656310191776226 * y4;
    constexpr double d = 0.08783463138207234 * y1 - 0.1694162967925622 * y2 +
                         0.08588057951595272 * y3 - 0.00429891410546283 * y4;
    constexpr double e = -0.042416883008123074 * y1 + 0.1115693827987602 * y2 -
                         0.09764676325265872 * y3 + 0.028494263462021576 * y4;
    const double x = 0.25 * (gapDb + 12);
    return releaseFrames_ * (a + x * (b + x * (c + x * (d + x * e))));
  }

  double sampleRate_;
  Curve curve_{0, 0, 1};
  double makeUp_ = 1;
  double attackFrames_ = 1;
  double releaseFrames_ = 1;
  double curveReleaseFrames_;
  State state_;
};

}  // namespace

std::unique_ptr<DeviceSound> createCompressor(double sampleRate) {
  return std::make_unique<Compressor>(sampleRate);
}

}  // namespace composer
