#pragma once

#include "arithmetic.h"

namespace composer {

// ---- Bending the sound at four times the sample rate, so that new overtones don't fold back ----

/// Half of a filter that splits the band in two. It delays the sound by next to nothing.
template <int COUNT>
struct AllPasses {
  float before[COUNT] = {};
  float after[COUNT] = {};

  float next(const float (&coefficients)[COUNT], float x) {
    for (int i = 0; i < COUNT; i++) {
      const float y = before[i] + coefficients[i] * (x - after[i]);
      before[i] = x;
      after[i] = keepSound(y);
      x = after[i];
    }
    return x;
  }
};

// From the elliptic half-band design in Valenzuela and Constantinides, "Digital signal processing
// schemes for efficient interpolation and decimation" (1983).
// Flat to 20 kHz at 44.1 kHz, and 80 dB down from 22.5 kHz.
constexpr float STEEP_EVEN[] = {0.057517185f, 0.392204435f, 0.713911428f, 0.904270154f};
constexpr float STEEP_ODD[] = {0.205933032f, 0.569338783f, 0.822958357f, 0.969458154f};
// The second doubling has more room.
constexpr float GENTLE_EVEN[] = {0.067013491f, 0.499129127f};
constexpr float GENTLE_ODD[] = {0.246876758f, 0.809598426f};

template <int COUNT>
struct HalfBand {
  AllPasses<COUNT> even;
  AllPasses<COUNT> odd;
};

struct Oversampler {
  HalfBand<4> firstUp, lastDown;
  HalfBand<2> secondUp, firstDown;

  template <typename Bend>
  float process(float x, Bend bend) {
    const float doubled[2] = {firstUp.even.next(STEEP_EVEN, x), firstUp.odd.next(STEEP_ODD, x)};
    float halved[2];
    for (int i = 0; i < 2; i++) {
      const float early = bend(secondUp.even.next(GENTLE_EVEN, doubled[i]));
      const float late = bend(secondUp.odd.next(GENTLE_ODD, doubled[i]));
      halved[i] = 0.5f * (firstDown.even.next(GENTLE_EVEN, late) + firstDown.odd.next(GENTLE_ODD, early));
    }
    return 0.5f * (lastDown.even.next(STEEP_EVEN, halved[1]) + lastDown.odd.next(STEEP_ODD, halved[0]));
  }
};

constexpr float OVERSAMPLING = 4;

}  // namespace composer
