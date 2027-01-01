#pragma once

namespace composer {

constexpr int SIDES = 2;
constexpr float TAU = 6.2831853f;

// ---- Arithmetic that is the same on every machine ----

inline float squareRoot(float x) { return __builtin_sqrtf(x); }

/// What is no number at all becomes `low`, so that the result can always be turned into an integer.
inline float clamp(float x, float low, float high) { return x > low ? (x < high ? x : high) : low; }

/// Drops what is too quiet to hear, which would slow the processor down, and anything that is not
/// a sound, which would otherwise stay in a feedback loop for good.
inline float keepSound(float x) {
  const float size = x < 0 ? -x : x;
  return size > 1e-15f && size < 1e6f ? x : 0.0f;
}

/// 2 to the power of x.
inline float powerOfTwo(float x) {
  x = clamp(x, -120.0f, 120.0f);
  const int whole = static_cast<int>(x + (x < 0 ? -0.5f : 0.5f));
  const float y = (x - static_cast<float>(whole)) * 0.69314718f;
  const float fraction =
      1 + y * (1 + y * (0.5f + y * (0.16666667f + y * (0.041666667f + y * (0.0083333333f + y * 0.0013888889f)))));
  return fraction * __builtin_bit_cast(float, (whole + 127) << 23);
}

/// The power of 2 that gives x, which must be above zero.
inline float logOfTwo(float x) {
  const int bits = __builtin_bit_cast(int, x);
  int whole = (bits >> 23) - 127;
  float rest = __builtin_bit_cast(float, (bits & 0x7fffff) | 0x3f800000);
  if (rest > 1.4142135f) {
    rest *= 0.5f;
    whole++;
  }
  const float y = (rest - 1) / (rest + 1);
  const float square = y * y;
  return static_cast<float>(whole) +
         y * 2.8853901f * (1 + square * (0.33333333f + square * (0.2f + square * 0.14285714f)));
}

inline float decibelsToGain(float db) { return powerOfTwo(db * 0.16609640f); }

/// What is quieter than -120 dB counts as that.
inline float gainToDecibels(float gain) { return 6.0205999f * logOfTwo(gain > 1e-6f ? gain : 1e-6f); }

inline float hyperbolicTangent(float x) {
  if (x > 9) return 1;
  if (x < -9) return -1;
  const float power = powerOfTwo(x * 2.8853901f);
  return (power - 1) / (power + 1);
}

/// The sine of an angle in turns, which must not be negative.
inline float sineOfTurns(float turns) {
  turns -= static_cast<float>(static_cast<int>(turns));
  const float triangle = turns < 0.25f ? turns : turns < 0.75f ? 0.5f - turns : turns - 1.0f;
  const float x = triangle * TAU;
  const float square = x * x;
  return x * (1 - square * (0.16666667f - square * (0.0083333333f - square * (0.00019841270f - square * 0.0000027557319f))));
}

/// Where a filter without a delay in its feedback has to be set for this frequency. It
/// would blow up above half the sample rate, which can be low on a headset, so it stops short of that.
inline float tangentOf(float hz, float sampleRate) {
  const float turns = hz / sampleRate;
  const float halfTurn = 0.5f * (turns < 0.45f ? turns : 0.45f);
  return sineOfTurns(halfTurn) / sineOfTurns(halfTurn + 0.25f);
}

/// How far a one-pole filter moves toward its input with every sample.
inline float onePoleStep(float hz, float sampleRate) {
  return 1 - powerOfTwo(-TAU * 1.4426950f * hz / sampleRate);
}

}  // namespace composer
