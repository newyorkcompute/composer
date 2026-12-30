#include "effects.h"

namespace {
struct InPlace {};
}  // namespace

/// Makes a voice where it will stay. A copy of one is larger than the stack of WebAssembly.
void* operator new(decltype(sizeof(0)), InPlace, void* place) noexcept { return place; }

namespace composer {
namespace {

constexpr int SIDES = 2;
constexpr float TAU = 6.2831853f;

// ---- Arithmetic that is the same on every machine ----

float squareRoot(float x) { return __builtin_sqrtf(x); }

float clamp(float x, float low, float high) { return x < low ? low : x > high ? high : x; }

/// Drops what is too quiet to hear, which would slow the processor down, and anything that is not
/// a sound, which would otherwise stay in a feedback loop for good.
float keepSound(float x) {
  const float size = x < 0 ? -x : x;
  return size > 1e-15f && size < 1e6f ? x : 0.0f;
}

/// 2 to the power of x.
float powerOfTwo(float x) {
  x = clamp(x, -120.0f, 120.0f);
  const int whole = static_cast<int>(x + (x < 0 ? -0.5f : 0.5f));
  const float y = (x - static_cast<float>(whole)) * 0.69314718f;
  const float fraction =
      1 + y * (1 + y * (0.5f + y * (0.16666667f + y * (0.041666667f + y * (0.0083333333f + y * 0.0013888889f)))));
  return fraction * __builtin_bit_cast(float, (whole + 127) << 23);
}

/// The power of 2 that gives x, which must be above zero.
float logOfTwo(float x) {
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

float decibelsToGain(float db) { return powerOfTwo(db * 0.16609640f); }

/// What is quieter than -120 dB counts as that.
float gainToDecibels(float gain) { return 6.0205999f * logOfTwo(gain > 1e-6f ? gain : 1e-6f); }

float hyperbolicTangent(float x) {
  if (x > 9) return 1;
  if (x < -9) return -1;
  const float power = powerOfTwo(x * 2.8853901f);
  return (power - 1) / (power + 1);
}

/// The sine of an angle in turns, which must not be negative.
float sineOfTurns(float turns) {
  turns -= static_cast<float>(static_cast<int>(turns));
  const float triangle = turns < 0.25f ? turns : turns < 0.75f ? 0.5f - turns : turns - 1.0f;
  const float x = triangle * TAU;
  const float square = x * x;
  return x * (1 - square * (0.16666667f - square * (0.0083333333f - square * (0.00019841270f - square * 0.0000027557319f))));
}

/// Where a filter without a delay in its feedback has to be set for this frequency. It
/// would blow up above half the sample rate, which can be low on a headset, so it stops short of that.
float tangentOf(float hz, float sampleRate) {
  const float turns = hz / sampleRate;
  const float halfTurn = 0.5f * (turns < 0.45f ? turns : 0.45f);
  return sineOfTurns(halfTurn) / sineOfTurns(halfTurn + 0.25f);
}

/// How far a one-pole filter moves toward its input with every sample.
float onePoleStep(float hz, float sampleRate) {
  return 1 - powerOfTwo(-TAU * 1.4426950f * hz / sampleRate);
}

/// A value that moves in a straight line over one block.
struct Glide {
  float value = 0;
  float step = 0;
  bool started = false;

  void begin(float target, int frames) {
    if (!started) value = target;
    started = true;
    step = (target - value) / static_cast<float>(frames);
  }
  float next() { return value += step; }
};

/// Both sides of a mix. Halfway, each is a little louder than half, like the app's other effects.
struct Mix {
  Glide dry;
  Glide wet;

  void begin(float amount, int frames) {
    dry.begin(amount >= 1 ? 0 : sineOfTurns(0.25f + amount * 0.25f), frames);
    wet.begin(sineOfTurns(amount * 0.25f), frames);
  }
};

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
/// The level that keeps its loudness whatever the drive.
constexpr float USUAL_LEVEL = 0.35f;

struct Drive {
  bool isDistortion = false;
  Oversampler oversamplers[SIDES];
  /// The tone filter of the distortion, or what the saturator removes below the lowest notes.
  float low[SIDES] = {};
  Glide gain, level, lowStep, offset, restingLevel;
  Mix mix;

  void beginGain(const float* settings, int frames) {
    gain.begin(decibelsToGain(settings[DRIVE_DB]), frames);
    mix.begin(settings[DRIVE_WET], frames);
  }

  /// `bend` gets the driven sound and gives back the wet one.
  template <typename Bend>
  void run(const float* input, float* output, int frames, Bend bend) {
    for (int i = 0; i < frames; i++) {
      const float g = gain.next(), l = level.next(), step = lowStep.next();
      const float bias = offset.next(), rest = restingLevel.next();
      const float dry = mix.dry.next(), wet = mix.wet.next();
      for (int side = 0; side < SIDES; side++) {
        const int at = side * frames + i;
        output[at] = oversamplers[side].process(keepSound(input[at]), [&](float x) {
          const float bent = (bend(g * x + bias) - rest) * l;
          low[side] = keepSound(low[side] + step * (bent - low[side]));
          return dry * x + wet * (isDistortion ? low[side] : bent - low[side]);
        });
      }
    }
  }
};

/// Clips hard but with a rounded corner.
float clip(float x) {
  const float square = x * x;
  return x / squareRoot(squareRoot(1 + square * square));
}

constexpr float DISTORTION_LEVEL = 0.24f;

void distort(Drive& drive, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const float gain = decibelsToGain(settings[DRIVE_DB]);
  drive.isDistortion = true;
  drive.beginGain(settings, frames);
  drive.level.begin(DISTORTION_LEVEL / clip(gain * USUAL_LEVEL), frames);
  drive.lowStep.begin(onePoleStep(settings[TONE_HZ], sampleRate * OVERSAMPLING), frames);
  drive.offset.begin(0, frames);
  drive.restingLevel.begin(0, frames);
  drive.run(input, output, frames, clip);
}

constexpr float SATURATOR_LEVEL = 0.7f;
constexpr float LOWEST_HZ = 12;

/// Warmth bends one half of the wave more than the other, which adds even overtones.
void saturate(Drive& drive, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const float gain = decibelsToGain(settings[DRIVE_DB]);
  const float offset = settings[WARMTH] * 0.8f;
  drive.isDistortion = false;
  drive.beginGain(settings, frames);
  drive.offset.begin(offset, frames);
  drive.restingLevel.begin(hyperbolicTangent(offset), frames);
  drive.level.begin(
      SATURATOR_LEVEL / (hyperbolicTangent(gain * USUAL_LEVEL + offset) - hyperbolicTangent(offset - gain * USUAL_LEVEL)),
      frames);
  drive.lowStep.begin(onePoleStep(LOWEST_HZ, sampleRate * OVERSAMPLING), frames);
  drive.run(input, output, frames, hyperbolicTangent);
}

// ---- Movement ----

/// A jump to another place in the cycle would click, so the old place fades into the new one.
constexpr float CATCH_UP_SECONDS = 0.01f;

struct Movement {
  float turns = 0;
  float behind = 0;
  float catchUp = 0;
  bool started = false;
  Glide rate;

  void moveTo(float next) {
    next -= static_cast<float>(static_cast<int>(next));
    if (next < 0) next += 1;
    if (started) {
      behind += turns - next;
      behind -= static_cast<float>(static_cast<int>(behind + (behind < 0 ? -0.5f : 0.5f)));
    }
    turns = next;
  }

  void begin(float hz, float sampleRate, int frames) {
    rate.begin(hz / sampleRate, frames);
    catchUp = onePoleStep(1 / (TAU * CATCH_UP_SECONDS), sampleRate);
    started = true;
  }

  /// The place in the cycle for this sample, from 0 to 2.
  float next() {
    const float now = turns + behind;
    behind = keepSound(behind - behind * catchUp);
    turns += rate.next();
    if (turns >= 1) turns -= 1;
    return now < 0 ? now + 1 : now;
  }
};

/// The right side is a quarter of a cycle ahead, which makes the sound wide.
constexpr float SIDE_TURNS = 0.25f;
/// Enough for the longest delay, 20 ms, up to 192 kHz. A power of two.
constexpr int LINE_SAMPLES = 4096;

struct SweptDelay {
  float lines[SIDES][LINE_SAMPLES] = {};
  int head = 0;
  Glide middle, reach, feedback, level;
  Mix mix;

  /// The sound this many samples ago, on a smooth curve through the four nearest samples.
  float read(int side, float samplesAgo) const {
    const int whole = static_cast<int>(samplesAgo);
    const float t = samplesAgo - static_cast<float>(whole);
    const float* line = lines[side];
    const auto ago = [&](int samples) { return line[(head - samples) & (LINE_SAMPLES - 1)]; };
    const float a = ago(whole - 1), b = ago(whole), c = ago(whole + 1), d = ago(whole + 2);
    const float slope = 0.5f * (c - a);
    const float bend = a - 2.5f * b + 2 * c - 0.5f * d;
    const float twist = 0.5f * (d - a) + 1.5f * (b - c);
    return ((twist * t + bend) * t + slope) * t + b;
  }

  void run(Movement& movement, const float* input, float* output, int frames) {
    for (int i = 0; i < frames; i++) {
      const float turns = movement.next();
      const float centre = middle.next(), width = reach.next(), back = feedback.next();
      const float loudness = level.next();
      const float dry = mix.dry.next(), wet = mix.wet.next() * loudness;
      for (int side = 0; side < SIDES; side++) {
        const int at = side * frames + i;
        const float x = keepSound(input[at]);
        const float delayed = read(side, centre + width * sineOfTurns(turns + SIDE_TURNS * static_cast<float>(side)));
        lines[side][head] = keepSound(x + delayed * back);
        output[at] = dry * x + wet * delayed;
      }
      head = (head + 1) & (LINE_SAMPLES - 1);
    }
  }
};

constexpr float CHORUS_MIDDLE_SECONDS = 0.012f;
constexpr float CHORUS_REACH_SECONDS = 0.008f;

void chorus(SweptDelay& delay, Movement& movement, const float* settings, float sampleRate, const float* input,
            float* output, int frames) {
  movement.begin(settings[CHORUS_RATE_HZ], sampleRate, frames);
  delay.middle.begin(CHORUS_MIDDLE_SECONDS * sampleRate, frames);
  delay.reach.begin(settings[CHORUS_DEPTH] * CHORUS_REACH_SECONDS * sampleRate, frames);
  delay.feedback.begin(0, frames);
  delay.level.begin(1, frames);
  delay.mix.begin(settings[CHORUS_WET], frames);
  delay.run(movement, input, output, frames);
}

constexpr float FLANGER_SHORTEST_SECONDS = 0.0005f;
constexpr float FLANGER_SWEEP_SECONDS = 0.007f;

void flange(SweptDelay& delay, Movement& movement, const float* settings, float sampleRate, const float* input,
            float* output, int frames) {
  const float reach = settings[FLANGER_DEPTH] * FLANGER_SWEEP_SECONDS * 0.5f;
  const float feedback = settings[FLANGER_FEEDBACK];
  movement.begin(settings[FLANGER_RATE_HZ], sampleRate, frames);
  delay.middle.begin((FLANGER_SHORTEST_SECONDS + reach) * sampleRate, frames);
  delay.reach.begin(reach * sampleRate, frames);
  delay.feedback.begin(feedback, frames);
  // Feedback piles up. This takes out as much as it adds to a sound with every frequency in it.
  delay.level.begin(squareRoot(1 - feedback * feedback), frames);
  delay.mix.begin(settings[FLANGER_WET], frames);
  delay.run(movement, input, output, frames);
}

struct Tremolo {
  Glide depth, spread;
};

/// Turns the sound down and up again. With the sides apart, it moves from left to right.
void tremble(Tremolo& tremolo, Movement& movement, const float* settings, float sampleRate, const float* input,
             float* output, int frames) {
  movement.begin(settings[TREMOLO_RATE_HZ], sampleRate, frames);
  tremolo.depth.begin(settings[TREMOLO_DEPTH] * 0.5f, frames);
  tremolo.spread.begin(settings[TREMOLO_SPREAD] * 0.5f, frames);
  for (int i = 0; i < frames; i++) {
    const float turns = movement.next();
    const float depth = tremolo.depth.next(), spread = tremolo.spread.next();
    for (int side = 0; side < SIDES; side++) {
      const int at = side * frames + i;
      output[at] = input[at] * (1 - depth + depth * sineOfTurns(turns + spread * static_cast<float>(side)));
    }
  }
}

constexpr int PHASER_STAGES = 6;
constexpr float PHASER_MIDDLE_HZ = 800;
/// How far it moves either way from the middle at full depth.
constexpr float PHASER_OCTAVES = 2;

struct Phaser {
  float stages[SIDES][PHASER_STAGES] = {};
  float last[SIDES] = {};
  Glide octaves, feedback, level;
  Mix mix;
};

/// Shifts the phase more the higher the sound, and moves where it does. Mixed with the sound
/// itself, that cuts three notches that sweep up and down.
void phase(Phaser& phaser, Movement& movement, const float* settings, float sampleRate, const float* input,
           float* output, int frames) {
  const float feedback = settings[PHASER_FEEDBACK];
  movement.begin(settings[PHASER_RATE_HZ], sampleRate, frames);
  phaser.octaves.begin(settings[PHASER_DEPTH] * PHASER_OCTAVES, frames);
  phaser.feedback.begin(feedback, frames);
  // As in the flanger.
  phaser.level.begin(squareRoot(1 - feedback * feedback), frames);
  phaser.mix.begin(settings[PHASER_WET], frames);
  for (int i = 0; i < frames; i++) {
    const float turns = movement.next();
    const float octaves = phaser.octaves.next(), back = phaser.feedback.next(), loudness = phaser.level.next();
    const float dry = phaser.mix.dry.next(), wet = phaser.mix.wet.next() * loudness;
    for (int side = 0; side < SIDES; side++) {
      const int at = side * frames + i;
      const float x = keepSound(input[at]);
      const float sweep = sineOfTurns(turns + SIDE_TURNS * static_cast<float>(side));
      const float hz = PHASER_MIDDLE_HZ * powerOfTwo(octaves * sweep);
      const float tangent = tangentOf(hz, sampleRate);
      const float coefficient = (tangent - 1) / (tangent + 1);
      float shifted = x + back * phaser.last[side];
      for (float& stage : phaser.stages[side]) {
        const float y = coefficient * shifted + stage;
        stage = keepSound(shifted - coefficient * y);
        shifted = y;
      }
      phaser.last[side] = keepSound(shifted);
      output[at] = dry * x + wet * shifted;
    }
  }
}

// ---- Coarse digital sound ----

/// Far above any real level. It keeps the steps countable.
constexpr float LOUDEST = 16;

struct Bitcrusher {
  float held[SIDES] = {};
  float passed = 1;
  Glide steps, rate;
  Mix mix;
};

/// Rounds the sound to a few levels, and holds each sample until the next is due.
void crush(Bitcrusher& crusher, const float* settings, float sampleRate, const float* input, float* output,
           int frames) {
  const float rate = settings[HELD_RATE_HZ] / sampleRate;
  // One bit is the sign.
  crusher.steps.begin(powerOfTwo(settings[BITS] - 1), frames);
  crusher.rate.begin(rate < 1 ? rate : 1, frames);
  crusher.mix.begin(settings[BITCRUSHER_WET], frames);
  for (int i = 0; i < frames; i++) {
    const float steps = crusher.steps.next(), step = crusher.rate.next();
    const float dry = crusher.mix.dry.next(), wet = crusher.mix.wet.next();
    const bool isDue = crusher.passed >= 1;
    if (isDue) crusher.passed -= 1;
    crusher.passed += step;
    for (int side = 0; side < SIDES; side++) {
      const int at = side * frames + i;
      const float x = keepSound(input[at]);
      if (isDue) {
        const float level = clamp(x, -LOUDEST, LOUDEST) * steps;
        crusher.held[side] = static_cast<float>(static_cast<int>(level + (level < 0 ? -0.5f : 0.5f))) / steps;
      }
      output[at] = dry * x + wet * crusher.held[side];
    }
  }
}

// ---- Level and stereo ----

struct Utility {
  /// How much of its own side, and of the other one, each side gets.
  Glide own[SIDES], other[SIDES];
};

/// Sets the level, how far apart the sides are, and which of them are upside down.
void adjust(Utility& utility, const float* settings, const float* input, float* output, int frames) {
  const float gain = decibelsToGain(settings[UTILITY_GAIN_DB]);
  const float width = settings[MONO] > 0.5f ? 0 : settings[WIDTH];
  const float flips[SIDES] = {settings[FLIP_LEFT] > 0.5f ? -1.f : 1.f, settings[FLIP_RIGHT] > 0.5f ? -1.f : 1.f};
  for (int side = 0; side < SIDES; side++) {
    utility.own[side].begin(gain * flips[side] * 0.5f * (1 + width), frames);
    utility.other[side].begin(gain * flips[1 - side] * 0.5f * (1 - width), frames);
  }
  for (int i = 0; i < frames; i++) {
    const float left = keepSound(input[i]), right = keepSound(input[frames + i]);
    output[i] = left * utility.own[0].next() + right * utility.other[0].next();
    output[frames + i] = right * utility.own[1].next() + left * utility.other[1].next();
  }
}

// ---- Loudness, with a look ahead ----

/// 5 ms, enough to turn the sound down or up without a click before a peak arrives.
int lookaheadFrames(float sampleRate) { return static_cast<int>(sampleRate) / 200; }

/// Enough for the look ahead up to 192 kHz. A power of two.
constexpr unsigned AHEAD_SAMPLES = 1024;

template <unsigned SAMPLES = AHEAD_SAMPLES>
struct Lookahead {
  float lines[SIDES][SAMPLES] = {};
  unsigned frame = 0;

  void put(int side, float x) { lines[side][frame % SAMPLES] = x; }
  float late(int side, unsigned ahead) const { return lines[side][(frame - ahead) % SAMPLES]; }
};

float louder(float a, float b) {
  if (a < 0) a = -a;
  if (b < 0) b = -b;
  return a > b ? a : b;
}

/// Gains are added up as whole numbers, so that the sum stays exact however long it runs.
constexpr float WHOLE_GAIN = 1 << 20;

struct Limiter {
  Lookahead<> sound;
  /// The lowest gain needed within the look ahead: a queue of rising gains, lowest first.
  float queuedGains[AHEAD_SAMPLES] = {};
  unsigned queuedFrames[AHEAD_SAMPLES] = {};
  unsigned queueStart = 0, queueEnd = 0;
  float held = 1;
  /// How far below full each recent gain is. Their average ramps the sound down ahead of a peak.
  int cuts[AHEAD_SAMPLES] = {};
  int cutSum = 0;
  Glide gain, ceiling, release;

  float lowestAhead(float needed, unsigned ahead) {
    const unsigned now = sound.frame;
    while (queueEnd != queueStart && queuedGains[(queueEnd - 1) % AHEAD_SAMPLES] >= needed) queueEnd--;
    queuedGains[queueEnd % AHEAD_SAMPLES] = needed;
    queuedFrames[queueEnd % AHEAD_SAMPLES] = now;
    queueEnd++;
    if (now - queuedFrames[queueStart % AHEAD_SAMPLES] > ahead) queueStart++;
    return queuedGains[queueStart % AHEAD_SAMPLES];
  }

  float nextGain(float needed, float step, unsigned ahead) {
    const float lowest = lowestAhead(needed, ahead);
    const float released = held + (1 - held) * step;
    held = lowest < released ? lowest : released > 0.99999f ? 1 : released;
    // Rounded up, so that no peak passes.
    const int cut = held < 1 ? static_cast<int>((1 - held) * WHOLE_GAIN) + 1 : 0;
    const unsigned now = sound.frame;
    cuts[now % AHEAD_SAMPLES] = cut;
    cutSum += cut - cuts[(now - ahead - 1) % AHEAD_SAMPLES];
    return 1 - static_cast<float>(cutSum) / (WHOLE_GAIN * static_cast<float>(ahead + 1));
  }
};

/// Turns peaks down before they arrive, so that none passes the ceiling.
void limit(Limiter& limiter, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const unsigned ahead = static_cast<unsigned>(lookaheadFrames(sampleRate));
  Lookahead<>& sound = limiter.sound;
  limiter.gain.begin(decibelsToGain(settings[LIMITER_GAIN_DB]), frames);
  limiter.ceiling.begin(decibelsToGain(settings[CEILING_DB]), frames);
  limiter.release.begin(onePoleStep(1 / (TAU * settings[LIMITER_RELEASE_SECONDS]), sampleRate), frames);
  for (int i = 0; i < frames; i++) {
    const float gain = limiter.gain.next(), ceiling = limiter.ceiling.next(), step = limiter.release.next();
    for (int side = 0; side < SIDES; side++) sound.put(side, keepSound(input[side * frames + i]) * gain);
    const float peak = louder(sound.late(0, 0), sound.late(1, 0));
    const float turned = limiter.nextGain(peak > ceiling ? ceiling / peak : 1, step, ahead);
    for (int side = 0; side < SIDES; side++) output[side * frames + i] = sound.late(side, ahead) * turned;
    sound.frame++;
  }
}

/// Keeps the gate open between the waves of the lowest notes.
constexpr float GATE_HOLD_SECONDS = 0.02f;
/// The lowest floor lets nothing through.
constexpr float SILENT_DB = -60;
/// After the release, a twentieth of the sound is left.
constexpr float TIMES_FADED = 3;

struct Gate {
  Lookahead<> sound;
  float open = 0;
  /// How many samples it stays open without a loud one.
  int left = 0;
  Glide threshold, release, floor;
};

/// Turns down what is quieter than the threshold. It opens before a loud sound arrives.
void gate(Gate& gate, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const int ahead = lookaheadFrames(sampleRate);
  const int hold = ahead + static_cast<int>(GATE_HOLD_SECONDS * sampleRate);
  const float opening = 1 / static_cast<float>(ahead);
  const float floor = settings[FLOOR_DB];
  Lookahead<>& sound = gate.sound;
  gate.threshold.begin(decibelsToGain(settings[GATE_THRESHOLD_DB]), frames);
  gate.release.begin(onePoleStep(TIMES_FADED / (TAU * settings[GATE_RELEASE_SECONDS]), sampleRate), frames);
  gate.floor.begin(floor > SILENT_DB ? decibelsToGain(floor) : 0, frames);
  for (int i = 0; i < frames; i++) {
    const float threshold = gate.threshold.next(), step = gate.release.next(), rest = 1 - gate.floor.next();
    for (int side = 0; side < SIDES; side++) sound.put(side, keepSound(input[side * frames + i]));
    if (louder(sound.late(0, 0), sound.late(1, 0)) >= threshold) gate.left = hold;
    if (gate.left > 0) {
      gate.left--;
      gate.open = clamp(gate.open + opening, 0, 1);
    } else {
      gate.open = keepSound(gate.open - gate.open * step);
    }
    const float turned = 1 - rest * (1 - gate.open);
    for (int side = 0; side < SIDES; side++) {
      output[side * frames + i] = sound.late(side, static_cast<unsigned>(ahead)) * turned;
    }
    sound.frame++;
  }
}

/// How many dB a sound is turned down. It gets there as fast as the attack, and back as fast as the
/// release, without following the single waves of what it listens to.
struct Follower {
  float highest = 0;
  float cutDb = 0;

  float next(float wantedDb, float attackStep, float releaseStep) {
    highest = wantedDb > highest ? wantedDb : keepSound(highest + (wantedDb - highest) * releaseStep);
    cutDb = keepSound(cutDb + (highest - cutDb) * attackStep);
    return cutDb;
  }
};

/// Splits a sound at one frequency, and can move while it plays. From Andrew Simper, "Solving the
/// continuous SVF equations using trapezoidal integration and equivalent currents" (2013).
struct StateFilter {
  /// Rings at no frequency.
  static constexpr float DAMPING = 1.4142135f;
  float first = 0, second = 0;
  float low = 0, band = 0;

  void next(float x, float tangent) {
    const float scale = 1 / (1 + tangent * (tangent + DAMPING));
    const float difference = x - second;
    band = scale * (first + tangent * difference);
    low = second + tangent * band;
    first = keepSound(2 * band - first);
    second = keepSound(2 * low - second);
  }
};

constexpr float DEESSER_ATTACK_SECONDS = 0.001f;
constexpr float DEESSER_RELEASE_SECONDS = 0.06f;
/// The shelf is halfway down here, so that it is nearly all the way down at the frequency itself.
constexpr float SHELF_BELOW = 0.70710678f;

struct Deesser {
  StateFilter listening[SIDES], shelves[SIDES];
  Follower follower;
  Glide listenAt, shelfAt, threshold, range;
};

/// Turns down only what is above a frequency, and only while that is loud, as in a sharp S.
void deess(Deesser& deesser, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const float attack = onePoleStep(TIMES_FADED / (TAU * DEESSER_ATTACK_SECONDS), sampleRate);
  const float release = onePoleStep(TIMES_FADED / (TAU * DEESSER_RELEASE_SECONDS), sampleRate);
  deesser.listenAt.begin(tangentOf(settings[DEESSER_HZ], sampleRate), frames);
  deesser.shelfAt.begin(tangentOf(settings[DEESSER_HZ] * SHELF_BELOW, sampleRate), frames);
  deesser.threshold.begin(settings[DEESSER_THRESHOLD_DB], frames);
  deesser.range.begin(settings[RANGE_DB], frames);
  for (int i = 0; i < frames; i++) {
    const float listenAt = deesser.listenAt.next(), shelfAt = deesser.shelfAt.next();
    float highs[SIDES];
    for (int side = 0; side < SIDES; side++) {
      const float x = keepSound(input[side * frames + i]);
      auto& filter = deesser.listening[side];
      filter.next(x, listenAt);
      highs[side] = x - StateFilter::DAMPING * filter.band - filter.low;
    }
    const float over = gainToDecibels(louder(highs[0], highs[1])) - deesser.threshold.next();
    const float cut = deesser.follower.next(clamp(over, 0, deesser.range.next()), attack, release);
    // Half of the cut in dB. At no cut the shelf leaves every sample as it is.
    const float half = decibelsToGain(-0.5f * cut);
    const float tangent = shelfAt * squareRoot(half);
    for (int side = 0; side < SIDES; side++) {
      const float x = keepSound(input[side * frames + i]);
      auto& filter = deesser.shelves[side];
      filter.next(x, tangent);
      output[side * frames + i] = half * half * x + StateFilter::DAMPING * (1 - half) * half * filter.band +
                                  (1 - half * half) * filter.low;
    }
  }
}

/// 6 ms, as long as the compressor of both engines, which it stands in for.
int duckerFrames(float sampleRate) { return static_cast<int>(sampleRate) * 6 / 1000; }

struct Ducker {
  /// Twice as long, because it looks further ahead than the others.
  Lookahead<2 * AHEAD_SAMPLES> sound;
  Follower follower;
  Glide threshold, slope, attack, release, knee;
};

/// A compressor that turns the sound down when another one gets loud. It adds no loudness of its
/// own, so that nothing changes while the other is quiet.
void duck(Ducker& ducker, const float* settings, float sampleRate, const float* input, float* output, int frames) {
  const unsigned ahead = static_cast<unsigned>(duckerFrames(sampleRate));
  auto& sound = ducker.sound;
  ducker.threshold.begin(settings[DUCKER_THRESHOLD_DB], frames);
  ducker.slope.begin(1 - 1 / settings[DUCKER_RATIO], frames);
  ducker.attack.begin(onePoleStep(TIMES_FADED / (TAU * settings[DUCKER_ATTACK_SECONDS]), sampleRate), frames);
  ducker.release.begin(onePoleStep(TIMES_FADED / (TAU * settings[DUCKER_RELEASE_SECONDS]), sampleRate), frames);
  ducker.knee.begin(settings[DUCKER_KNEE_DB], frames);
  const float* other = input + SIDES * frames;
  for (int i = 0; i < frames; i++) {
    const float threshold = ducker.threshold.next(), slope = ducker.slope.next(), knee = ducker.knee.next();
    const float attack = ducker.attack.next(), release = ducker.release.next();
    const float over = gainToDecibels(louder(keepSound(other[i]), keepSound(other[frames + i]))) - threshold;
    // The knee starts at the threshold, as in the compressor.
    const float wanted = over <= 0 ? 0 : over < knee ? slope * over * over / (2 * knee) : slope * (over - 0.5f * knee);
    const float turned = decibelsToGain(-ducker.follower.next(wanted, attack, release));
    for (int side = 0; side < SIDES; side++) {
      sound.put(side, keepSound(input[side * frames + i]));
      output[side * frames + i] = sound.late(side, ahead) * turned;
    }
    sound.frame++;
  }
}

}  // namespace

// ---- One effect on one channel ----

struct alignas(16) Voice {
  int effect = 0;
  float sampleRate = 0;
  Movement movement;
  Drive drive;
  SweptDelay delay;
  Tremolo tremolo;
  Phaser phaser;
  Bitcrusher crusher;
  Limiter limiter;
  Gate gate;
  Utility utility;
  Deesser deesser;
  Ducker ducker;
};

int composer_voice_bytes() { return sizeof(Voice); }

int composer_latency_frames(int effect, float sampleRate) {
  if (effect == DUCKER) return duckerFrames(sampleRate);
  return effect == LIMITER || effect == GATE ? lookaheadFrames(sampleRate) : 0;
}

void composer_start(Voice* voice, int effect, float sampleRate) {
  new (InPlace{}, voice) Voice{};
  voice->effect = effect;
  voice->sampleRate = sampleRate;
}

void composer_move_to(Voice* voice, float turns) { voice->movement.moveTo(turns); }

void composer_process(Voice* voice, const float* settings, const float* input, float* output, int frames) {
  auto& [effect, sampleRate, movement, drive, delay, tremolo, phaser, crusher, limiter, gated, utility, deesser, ducker] =
      *voice;
  switch (effect) {
    case DISTORTION: return distort(drive, settings, sampleRate, input, output, frames);
    case SATURATOR: return saturate(drive, settings, sampleRate, input, output, frames);
    case CHORUS: return chorus(delay, movement, settings, sampleRate, input, output, frames);
    case FLANGER: return flange(delay, movement, settings, sampleRate, input, output, frames);
    case TREMOLO: return tremble(tremolo, movement, settings, sampleRate, input, output, frames);
    case PHASER: return phase(phaser, movement, settings, sampleRate, input, output, frames);
    case BITCRUSHER: return crush(crusher, settings, sampleRate, input, output, frames);
    case LIMITER: return limit(limiter, settings, sampleRate, input, output, frames);
    case GATE: return gate(gated, settings, sampleRate, input, output, frames);
    case UTILITY: return adjust(utility, settings, input, output, frames);
    case DEESSER: return deess(deesser, settings, sampleRate, input, output, frames);
    case DUCKER: return duck(ducker, settings, sampleRate, input, output, frames);
  }
}

}  // namespace composer
