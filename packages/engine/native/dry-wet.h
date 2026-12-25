#pragma once

#include <cmath>

namespace composer {

/// How much of the sound stays as it was, and how much of the effect comes on top. The browser's
/// crossfade, which keeps the loudness about the same.
struct DryWet {
  float dry;
  float wet;

  explicit DryWet(float amount)
      : dry(static_cast<float>(std::cos(amount * std::acos(0.0)))),
        wet(static_cast<float>(std::sin(amount * std::acos(0.0)))) {}
};

}  // namespace composer
