#include "setting.h"

#include <algorithm>
#include <cmath>

namespace composer {

size_t Setting::nextPoint(double frame) const {
  const auto isLater = [](double at, const CurvePoint& point) { return at < point.at; };
  return static_cast<size_t>(std::upper_bound(points.begin(), points.end(), frame, isLater) - points.begin());
}

float Setting::valueBefore(size_t next, double frame) const {
  if (next == 0) return base;
  const auto& from = points[next - 1];
  if (next == points.size() || points[next].shape == Shape::SET) return from.value;
  const auto& to = points[next];
  const double share = (frame - from.at) / (to.at - from.at);
  if (to.shape == Shape::LINEAR) return static_cast<float>(from.value + (to.value - from.value) * share);
  return static_cast<float>(from.value * std::pow(static_cast<double>(to.value) / from.value, share));
}

float Setting::at(const Place& place) const {
  if (points.empty() || !place.followsCurves) return base;
  return valueBefore(nextPoint(place.frame), place.frame);
}

bool Setting::movesIn(const Place& place, int frames) const {
  if (points.empty() || !place.followsCurves || !place.isMoving) return false;
  const size_t next = nextPoint(place.frame);
  if (next == points.size()) return false;
  if (points[next].at < place.frame + frames) return true;
  return next > 0 && points[next].shape != Shape::SET && points[next].value != points[next - 1].value;
}

double Setting::sumUntil(double frame) const {
  if (frame < 0) return base * frame;
  double sum = 0;
  double from = 0;
  float value = base;
  for (size_t next = 0; next <= points.size() && from < frame; next += 1) {
    const double to = next < points.size() ? std::min(points[next].at, frame) : frame;
    // Where it gets to just before any jump at the point.
    const bool isRamp = next > 0 && next < points.size() && points[next].shape != Shape::SET && to > from;
    const float end = !isRamp ? value : to < points[next].at ? valueBefore(next, to) : points[next].value;
    const double growth = isRamp && points[next].shape == Shape::EXPONENTIAL ? std::log(end / value) : 0;
    // The average along an exponential ramp, or else along a straight line.
    const double average = std::fabs(growth) > 1e-6 ? (end - value) / growth : (value + end) / 2;
    sum += average * (to - from);
    from = to;
    if (next < points.size()) value = points[next].value;
  }
  return sum;
}

}  // namespace composer
