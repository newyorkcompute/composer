#include "recipe.h"

#include "arithmetic.h"
#include "in-place.h"
#include "oversampler.h"

namespace composer {

using namespace recipe;

namespace {

/// Blocks work on this many frames at a time, and on fewer at the edges of what the caller asks for.
constexpr int CHUNK = 32;
/// An echo always comes from an earlier chunk, so loops need no order.
constexpr float SHORTEST_ECHO_FRAMES = CHUNK + 2;
constexpr float LOWEST_SAMPLE_RATE = 8000;
constexpr float HIGHEST_SAMPLE_RATE = 384000;
constexpr float LONGEST_ECHO_SECONDS = 2.5f;
constexpr float KNOB_SECONDS = 0.01f;
/// Of a knob, and of a number in a program.
constexpr float MAX_NUMBER = 1e6f;
/// About +12 dB. More than that in a loop is a loop that grows.
constexpr float LINE_CEILING = 4;
/// About +6 dB.
constexpr float OUTPUT_CEILING = 2;

using Signal = float[SIDES][CHUNK];

struct Row {
  int block = INPUT;
  int from[3] = {};
  float fixed[4] = {};
};

/// What a block remembers from one sample to the next.
struct State {
  float sides[SIDES][4] = {};
  Oversampler oversamplers[SIDES];
  /// Of a block that goes round and round: how often it has since the start of the song.
  double turns = 0;
  /// How far it is from where it should be, after a jump in the song.
  float behind[SIDES] = {};
  int head = 0;
  /// The memory of a reverb or a pitch block.
  float* buffer = nullptr;
  int bufferFrames = 0;
  /// Settings that depend on the sample rate.
  float steps[2] = {};
  float knownHz = -1;
  float tangent = 0;
};

struct Line {
  float* sides[SIDES] = {};
};

// ---- Memory ----

int powerOfTwoAbove(float frames) {
  int size = 1;
  while (static_cast<float>(size) < frames) size *= 2;
  return size;
}

int lineFrames(float sampleRate) { return powerOfTwoAbove(LONGEST_ECHO_SECONDS * sampleRate + 8); }

constexpr int REVERB_LINES = 8;
/// Of a reverb of size 1, at 48 kHz. Prime numbers, so that the echoes don't fall together.
constexpr int REVERB_FRAMES[REVERB_LINES] = {1423, 1777, 2137, 2477, 2879, 3299, 3697, 4177};
constexpr float PITCH_WINDOW_SECONDS = 0.09f;

float reverbScale(float size, float sampleRate) { return size * sampleRate / 48000; }

int bufferFramesOf(const Row& row, float sampleRate) {
  if (row.block == REVERB) {
    return powerOfTwoAbove(REVERB_FRAMES[REVERB_LINES - 1] * reverbScale(row.fixed[0], sampleRate) + 1);
  }
  return row.block == PITCH ? powerOfTwoAbove(PITCH_WINDOW_SECONDS * sampleRate + 8) : 0;
}

int bufferCountOf(const Row& row) { return row.block == REVERB ? REVERB_LINES : SIDES; }

Row readRow(const float* program, int index) {
  const float* values = program + PROGRAM_HEADER + index * ROW_VALUES;
  Row row;
  row.block = static_cast<int>(values[0]);
  for (int i = 0; i < 3; i++) row.from[i] = static_cast<int>(values[1 + i]);
  for (int i = 0; i < 4; i++) row.fixed[i] = values[4 + i];
  return row;
}

// ---- Checks, off the audio thread ----

bool isWithin(float x, float low, float high) { return x >= low && x <= high; }

/// Whether the numbers that stay as they are make sense.
bool isGood(const Row& row) {
  const auto& [a, b, c, d] = row.fixed;
  switch (row.block) {
    case KNOB: return isWithin(a, 0, MAX_KNOBS - 1);
    case READ:
    case WRITE: return isWithin(a, 0, MAX_LINES - 1);
    case LFO: return isWithin(a, 0, 4) && isWithin(b, 0, 1);
    case LOWPASS:
    case HIGHPASS:
    case BANDPASS: return isWithin(a, 0, 1);
    case SATURATE: return isWithin(a, 0, 1);
    case FOLLOW: return isWithin(a, 0.0001f, 5) && isWithin(b, 0.0001f, 5);
    case REVERB: return isWithin(a, 0.1f, 2) && isWithin(b, 0, 1);
    case PITCH: return isWithin(a, 0.25f, 4);
    default: return true;
  }
}

struct Needs {
  bool isGood = false;
  int lines = 0;
  long long frames = 0;
};

Needs needsOf(const float* program, int values, float sampleRate) {
  Needs needs;
  if (!isWithin(sampleRate, LOWEST_SAMPLE_RATE, HIGHEST_SAMPLE_RATE)) return needs;
  if (values < PROGRAM_HEADER || !isWithin(program[0], 1, MAX_ROWS)) return needs;
  const int count = static_cast<int>(program[0]);
  if (values != PROGRAM_HEADER + count * ROW_VALUES) return needs;
  if (!isWithin(program[1], 0, static_cast<float>(count - 1))) return needs;
  int counts[BLOCK_COUNT] = {};
  for (int index = 0; index < count; index++) {
    const float* given = program + PROGRAM_HEADER + index * ROW_VALUES;
    if (!isWithin(given[0], 0, BLOCK_COUNT - 1)) return needs;
    // Only what came before, so that nothing waits for itself.
    for (int i = 1; i < 4; i++) {
      if (!isWithin(given[i], 0, static_cast<float>(index > 0 ? index - 1 : 0))) return needs;
    }
    for (int i = 4; i < ROW_VALUES; i++) {
      if (!isWithin(given[i], -MAX_NUMBER, MAX_NUMBER)) return needs;
    }
    const Row row = readRow(program, index);
    if ((row.block == INPUT) != (index == 0) || !isGood(row)) return needs;
    counts[row.block]++;
    if (row.block == READ || row.block == WRITE) {
      const int line = static_cast<int>(row.fixed[0]) + 1;
      if (line > needs.lines) needs.lines = line;
    }
    needs.frames += static_cast<long long>(bufferFramesOf(row, sampleRate)) * bufferCountOf(row);
  }
  if (counts[SATURATE] > MAX_SATURATE || counts[REVERB] > MAX_REVERB || counts[PITCH] > MAX_PITCH) return needs;
  needs.frames += static_cast<long long>(needs.lines) * SIDES * lineFrames(sampleRate);
  needs.isGood = true;
  return needs;
}

}  // namespace

struct alignas(16) RecipeVoice {
  float sampleRate = 0;
  int rowCount = 0;
  int heard = 0;
  Row rows[MAX_ROWS];
  State states[MAX_ROWS];
  Signal signals[MAX_ROWS] = {};

  float knobs[MAX_KNOBS] = {};
  float knobTargets[MAX_KNOBS] = {};
  float knobStep = 0;
  bool hasStarted = false;

  Line lines[MAX_LINES];
  int lineCount = 0;
  int lineFrames = 0;
  int head = 0;
  /// Everything behind the voice: the lines, the reverbs and the pitch blocks.
  float* memory = nullptr;
  long long memoryFrames = 0;

  /// Where the next block is, if nothing jumps.
  double frame = 0;
  double framesPerBeat = 0;
  bool hasJumped = true;
  /// Zero while the song stands still.
  float noise = 0;
  float noiseTarget = 0;
  /// Turns the output down at once when it gets too loud, and slowly back up.
  float ceiling = 1;
};

namespace {

// ---- Parts of blocks ----

long long floorOf(double x) {
  const auto whole = static_cast<long long>(x);
  return static_cast<double>(whole) > x ? whole - 1 : whole;
}

float fractionOf(double x) { return static_cast<float>(x - static_cast<double>(floorOf(x))); }

/// A number from -1 to 1 that is always the same for the same place in the song.
float randomAt(long long at, int seed) {
  auto bits = static_cast<unsigned long long>(at + 1) * 0x9E3779B97F4A7C15ull;
  bits ^= static_cast<unsigned long long>(seed) * 0xD6E8FEB86659FD93ull;
  bits ^= bits >> 30;
  bits *= 0xBF58476D1CE4E5B9ull;
  bits ^= bits >> 27;
  bits *= 0x94D049BB133111EBull;
  return static_cast<float>(static_cast<int>(bits >> 32)) * (1.0f / 2147483648.0f);
}

/// The sound between two samples, on a smooth curve through the four nearest. `mask` is the length
/// of the line, which is a power of two, less one.
float readBetween(const float* line, int mask, int head, float ago) {
  const int whole = static_cast<int>(ago);
  const float t = ago - static_cast<float>(whole);
  const float a = line[(head - whole + 1) & mask], b = line[(head - whole) & mask];
  const float c = line[(head - whole - 1) & mask], d = line[(head - whole - 2) & mask];
  const float slope = 0.5f * (c - a);
  const float bend = a - 2.5f * b + 2 * c - 0.5f * d;
  const float twist = 0.5f * (d - a) + 1.5f * (b - c);
  return ((twist * t + bend) * t + slope) * t + b;
}

enum Shape { SINE, TRIANGLE, RAMP, SQUARE, DRIFT };

float shapeAt(int shape, double turns, int seed) {
  const long long whole = floorOf(turns);
  const float t = static_cast<float>(turns - static_cast<double>(whole));
  switch (shape) {
    case SINE: return sineOfTurns(t);
    case TRIANGLE: return 1 - 4 * (t < 0.5f ? 0.5f - t : t - 0.5f);
    case RAMP: return 2 * t - 1;
    case SQUARE: return t < 0.5f ? 1.0f : -1.0f;
    default: {
      const float from = randomAt(whole, seed), to = randomAt(whole + 1, seed);
      return from + (to - from) * t * t * (3 - 2 * t);
    }
  }
}

constexpr double MAX_TURNS_PER_FRAME = 0.5;

/// Moves up and down by itself. Its place follows from the place in the song, so that it sounds the
/// same wherever playback starts, as long as its rate stays the same. Where it is after the rate moved
/// depends on all that came before, and a jump counts with the rate of that moment.
/// After a jump it glides there, so that nothing clicks.
void move(const RecipeVoice& voice, const Row& row, State& state, int seed, const Signal& rate, Signal& out, int frames) {
  const int shape = static_cast<int>(row.fixed[0]);
  const double perRate = row.fixed[2] > 0 ? 1 / voice.framesPerBeat : 1 / static_cast<double>(voice.sampleRate);
  const auto turnsPerFrame = [&](int i) {
    const double turns = static_cast<double>(rate[0][i]) * perRate;
    return turns > MAX_TURNS_PER_FRAME ? MAX_TURNS_PER_FRAME : turns > 0 ? turns : 0;
  };
  const auto valueOf = [&](int side) { return shapeAt(shape, state.turns + side * row.fixed[1], seed + side * 991); };
  if (voice.hasJumped) {
    float before[SIDES];
    for (int side = 0; side < SIDES; side++) before[side] = valueOf(side) + state.behind[side];
    state.turns = voice.frame * turnsPerFrame(0);
    for (int side = 0; side < SIDES; side++) state.behind[side] = voice.hasStarted ? before[side] - valueOf(side) : 0;
  }
  for (int i = 0; i < frames; i++) {
    for (int side = 0; side < SIDES; side++) {
      out[side][i] = valueOf(side) + state.behind[side];
      state.behind[side] = keepSound(state.behind[side] - state.behind[side] * voice.knobStep);
    }
    state.turns += turnsPerFrame(i);
  }
}

/// A filter that can move with every sample. See StateFilter in effects.cpp.
void filter(const RecipeVoice& voice, const Row& row, State& state, const Signal& in, const Signal& hz, Signal& out, int frames) {
  // At the highest peak it rings, but always dies away.
  const float damping = 1.4142135f - 1.33f * row.fixed[0];
  for (int i = 0; i < frames; i++) {
    const float cutoff = clamp(hz[0][i], 10, voice.sampleRate);
    if (cutoff != state.knownHz) {
      state.knownHz = cutoff;
      state.tangent = tangentOf(cutoff, voice.sampleRate);
    }
    const float tangent = state.tangent;
    const float scale = 1 / (1 + tangent * (tangent + damping));
    for (int side = 0; side < SIDES; side++) {
      auto& [first, second, unused, alsoUnused] = state.sides[side];
      const float x = in[side][i];
      const float band = scale * (first + tangent * (x - second));
      const float low = second + tangent * band;
      first = keepSound(2 * band - first);
      second = keepSound(2 * low - second);
      out[side][i] = row.block == LOWPASS ? low : row.block == BANDPASS ? damping * band : x - damping * band - low;
    }
  }
}

/// Rounds the peaks off. More drive sounds dirtier, but only about half as much louder.
void saturate(const Row& row, State& state, const Signal& in, const Signal& drive, Signal& out, int frames) {
  const float lean = row.fixed[0];
  const auto bend = [](float x) { return x / squareRoot(1 + x * x); };
  const float rest = bend(lean);
  for (int side = 0; side < SIDES; side++) {
    for (int i = 0; i < frames; i++) {
      const float gain = clamp(drive[side][i], 0.01f, 250);
      const float level = 1 / squareRoot(gain);
      out[side][i] = state.oversamplers[side].process(keepSound(in[side][i]), [&](float x) {
        return (bend(x * gain + lean) - rest) * level;
      });
    }
  }
}

/// Eight echoes that feed each other.
void reverberate(const RecipeVoice& voice, const Row& row, State& state, const Signal& in, const Signal& keep, Signal& out, int frames) {
  const float scale = reverbScale(row.fixed[0], voice.sampleRate);
  const int size = state.bufferFrames, mask = size - 1;
  float* lows = state.sides[0];
  for (int i = 0; i < frames; i++) {
    const float kept = clamp(keep[0][i], 0, 0.985f);
    float echoes[REVERB_LINES];
    float sum = 0;
    for (int line = 0; line < REVERB_LINES; line++) {
      const int ago = static_cast<int>(static_cast<float>(REVERB_FRAMES[line]) * scale);
      const float echo = state.buffer[line * size + ((state.head - ago) & mask)];
      lows[line] = keepSound(lows[line] + (echo - lows[line]) * state.steps[0]);
      echoes[line] = lows[line];
      sum += echoes[line];
    }
    out[0][i] = 0.5f * (echoes[0] - echoes[2] + echoes[4] - echoes[6]);
    out[1][i] = 0.5f * (echoes[1] - echoes[3] + echoes[5] - echoes[7]);
    for (int line = 0; line < REVERB_LINES; line++) {
      const float fed = (line & 2 ? -0.5f : 0.5f) * in[line & 1][i];
      const float next = fed + (echoes[line] - 0.25f * sum) * kept;
      state.buffer[line * size + state.head] = clamp(keepSound(next), -2 * LINE_CEILING, 2 * LINE_CEILING);
    }
    state.head = (state.head + 1) & mask;
  }
}

/// Plays what just went by faster or slower, in two overlapping windows.
void shiftPitch(const RecipeVoice& voice, const Row& row, State& state, const Signal& in, Signal& out, int frames) {
  const float window = PITCH_WINDOW_SECONDS * voice.sampleRate;
  const int size = state.bufferFrames, mask = size - 1;
  const double turnsPerFrame = static_cast<double>((1 - row.fixed[0]) / window);
  if (voice.hasJumped) state.turns = voice.frame * turnsPerFrame;
  for (int i = 0; i < frames; i++) {
    const float phase = fractionOf(state.turns);
    const float other = fractionOf(state.turns + 0.5);
    const float share = 0.5f - 0.5f * sineOfTurns(phase + 0.25f);
    state.turns += turnsPerFrame;
    for (int side = 0; side < SIDES; side++) {
      float* line = state.buffer + side * size;
      line[state.head] = keepSound(in[side][i]);
      out[side][i] = share * readBetween(line, mask, state.head, 3 + phase * window) +
                     (1 - share) * readBetween(line, mask, state.head, 3 + other * window);
    }
    state.head = (state.head + 1) & mask;
  }
}

// ---- Running a recipe ----

void runRow(RecipeVoice& voice, int index, int frames) {
  const Row& row = voice.rows[index];
  State& state = voice.states[index];
  Signal& out = voice.signals[index];
  const Signal& a = voice.signals[row.from[0]];
  const Signal& b = voice.signals[row.from[1]];
  const Signal& c = voice.signals[row.from[2]];
  const auto& fixed = row.fixed;
  const auto each = [&](auto next) {
    for (int side = 0; side < SIDES; side++) {
      for (int i = 0; i < frames; i++) out[side][i] = next(side, i);
    }
  };
  switch (row.block) {
    case KNOB: {
      // From a straight line, or an even number of octaves for as far as the knob turns.
      const int knob = static_cast<int>(fixed[0]);
      const float target = voice.knobTargets[knob];
      float value = voice.knobs[knob];
      const auto reach = [&] {
        const float x = fixed[1] + fixed[2] * value;
        return fixed[3] > 0 ? powerOfTwo(x) : x;
      };
      if (value == target) {
        const float still = reach();
        return each([&](int, int) { return still; });
      }
      for (int i = 0; i < frames; i++) {
        value += (target - value) * voice.knobStep;
        out[0][i] = out[1][i] = reach();
      }
      return;
    }
    case NUMBER: return each([&](int, int) { return fixed[0]; });
    case ADD: return each([&](int side, int i) { return a[side][i] + b[side][i]; });
    case MULTIPLY: return each([&](int side, int i) { return a[side][i] * b[side][i]; });
    case MIX: return each([&](int side, int i) { return a[side][i] + (b[side][i] - a[side][i]) * c[side][i]; });
    case RANGE: return each([&](int side, int i) { return clamp(a[side][i] * fixed[0] + fixed[1], fixed[2], fixed[3]); });
    case BEATS: {
      const float secondsPerBeat = static_cast<float>(voice.framesPerBeat / static_cast<double>(voice.sampleRate));
      return each([&](int side, int i) { return a[side][i] * secondsPerBeat; });
    }
    case GAIN: return each([&](int side, int i) { return a[side][i] * decibelsToGain(clamp(b[side][i], -120, 48)); });
    case LFO: return move(voice, row, state, 77 + index, a, out, frames);
    case NOISE: {
      const long long first = floorOf(voice.frame);
      float level = voice.noise;
      for (int i = 0; i < frames; i++) {
        level += (voice.noiseTarget - level) * voice.knobStep;
        for (int side = 0; side < SIDES; side++) {
          out[side][i] = level * randomAt(first + i, static_cast<int>(fixed[0]) * 2 + side);
        }
      }
      return;
    }
    case LOWPASS:
    case HIGHPASS:
    case BANDPASS: return filter(voice, row, state, a, b, out, frames);
    case SATURATE: return saturate(row, state, a, b, out, frames);
    case CRUSH:
      return each([&](int side, int i) {
        // One bit is the sign.
        const float steps = powerOfTwo(clamp(b[side][i], 1, 16) - 1);
        const float level = clamp(a[side][i], -LINE_CEILING, LINE_CEILING) * steps;
        return static_cast<float>(static_cast<int>(level + (level < 0 ? -0.5f : 0.5f))) / steps;
      });
    case HOLD:
      for (int i = 0; i < frames; i++) {
        const double step = static_cast<double>(clamp(b[0][i], 50, voice.sampleRate) / voice.sampleRate);
        if (i == 0 && voice.hasJumped) state.turns = voice.frame * step;
        const bool isDue = floorOf(state.turns + step) > floorOf(state.turns);
        state.turns += step;
        for (int side = 0; side < SIDES; side++) {
          float& held = state.sides[side][0];
          if (isDue) held = a[side][i];
          out[side][i] = held;
        }
      }
      return;
    case FOLLOW:
      for (int i = 0; i < frames; i++) {
        float& level = state.sides[0][0];
        const float left = a[0][i] < 0 ? -a[0][i] : a[0][i], right = a[1][i] < 0 ? -a[1][i] : a[1][i];
        const float loudest = left > right ? left : right;
        level = keepSound(level + (loudest - level) * state.steps[loudest > level ? 0 : 1]);
        out[0][i] = out[1][i] = level;
      }
      return;
    case READ: {
      const Line& line = voice.lines[static_cast<int>(fixed[0])];
      const float longest = static_cast<float>(voice.lineFrames - CHUNK - 4);
      return each([&](int side, int i) {
        const float ago = clamp(keepSound(a[side][i]) * voice.sampleRate, SHORTEST_ECHO_FRAMES, longest);
        return readBetween(line.sides[side], voice.lineFrames - 1, voice.head + i, ago);
      });
    }
    case WRITE: {
      const Line& line = voice.lines[static_cast<int>(fixed[0])];
      return each([&](int side, int i) {
        const float x = clamp(keepSound(a[side][i]), -LINE_CEILING, LINE_CEILING);
        return line.sides[side][(voice.head + i) & (voice.lineFrames - 1)] = x;
      });
    }
    case REVERB: return reverberate(voice, row, state, a, b, out, frames);
    case PITCH: return shiftPitch(voice, row, state, a, out, frames);
    case SWAP: return each([&](int side, int i) { return a[1 - side][i]; });
    case WIDTH:
      return each([&](int side, int i) {
        const float middle = 0.5f * (a[0][i] + a[1][i]);
        return middle + (a[side][i] - middle) * b[side][i];
      });
    case PAN:
      return each([&](int side, int i) {
        const float place = clamp(b[0][i], -1, 1);
        const float level = side == 0 ? 1 - place : 1 + place;
        return a[side][i] * (level < 1 ? level : 1);
      });
  }
}

/// Hands out the memory, with nothing heard yet.
void clear(RecipeVoice& voice) {
  for (long long i = 0; i < voice.memoryFrames; i++) voice.memory[i] = 0;
  float* next = voice.memory;
  for (int line = 0; line < voice.lineCount; line++) {
    for (float*& side : voice.lines[line].sides) {
      side = next;
      next += voice.lineFrames;
    }
  }
  for (int index = 0; index < voice.rowCount; index++) {
    const Row& row = voice.rows[index];
    State& state = *new (InPlace{}, &voice.states[index]) State{};
    state.bufferFrames = bufferFramesOf(row, voice.sampleRate);
    if (state.bufferFrames > 0) {
      state.buffer = next;
      next += static_cast<long long>(state.bufferFrames) * bufferCountOf(row);
    }
    if (row.block == FOLLOW) {
      for (int i = 0; i < 2; i++) state.steps[i] = onePoleStep(1 / (TAU * row.fixed[i]), voice.sampleRate);
    }
    // From 500 Hz to 16 kHz.
    if (row.block == REVERB) state.steps[0] = onePoleStep(500 * powerOfTwo(5 * row.fixed[1]), voice.sampleRate);
  }
  voice.hasStarted = false;
  voice.hasJumped = true;
}

/// A loud peak is turned down at once, and what is no sound at all becomes the sound from before.
/// No block remembers a number that is no sound, so nothing has to start over.
void finish(RecipeVoice& voice, float* output, int stride, int frames) {
  const Signal& dry = voice.signals[0];
  const Signal& wet = voice.signals[voice.heard];
  for (int i = 0; i < frames; i++) {
    float sides[SIDES];
    float peak = 0;
    for (int side = 0; side < SIDES; side++) {
      const float x = wet[side][i];
      const bool isSound = x > -1e6f && x < 1e6f;
      sides[side] = isSound ? x : dry[side][i];
      const float size = sides[side] < 0 ? -sides[side] : sides[side];
      if (size > peak) peak = size;
    }
    const float needed = peak > OUTPUT_CEILING ? OUTPUT_CEILING / peak : 1;
    voice.ceiling += (1 - voice.ceiling) * 0.05f * voice.knobStep;
    if (needed < voice.ceiling) voice.ceiling = needed;
    for (int side = 0; side < SIDES; side++) {
      output[side * stride + i] = clamp(sides[side] * voice.ceiling, -OUTPUT_CEILING, OUTPUT_CEILING);
    }
  }
}

void copy(float* to, const float* from, long long count) {
  for (long long i = 0; i < count; i++) to[i] = from[i];
}

bool isSameRecipe(const RecipeVoice& one, const RecipeVoice& other) {
  if (one.rowCount != other.rowCount || one.heard != other.heard || one.sampleRate != other.sampleRate) return false;
  for (int index = 0; index < one.rowCount; index++) {
    const Row &a = one.rows[index], &b = other.rows[index];
    if (a.block != b.block) return false;
    for (int i = 0; i < 3; i++) {
      if (a.from[i] != b.from[i]) return false;
    }
    for (int i = 0; i < 4; i++) {
      if (a.fixed[i] != b.fixed[i]) return false;
    }
  }
  return true;
}

/// Takes over everything, but in memory of its own.
void goOnFrom(RecipeVoice& voice, const RecipeVoice& other) {
  float* const memory = voice.memory;
  copy(memory, other.memory, voice.memoryFrames);
  voice = other;
  voice.memory = memory;
  const auto own = [&](float* known) { return known ? memory + (known - other.memory) : nullptr; };
  for (auto& line : voice.lines) {
    for (float*& side : line.sides) side = own(side);
  }
  for (int index = 0; index < voice.rowCount; index++) voice.states[index].buffer = own(voice.states[index].buffer);
}

/// The first reverb goes on as the first one, and so on.
void carryBuffers(RecipeVoice& voice, const RecipeVoice& other, int block) {
  int after = 0;
  for (int index = 0; index < voice.rowCount; index++) {
    if (voice.rows[index].block != block) continue;
    while (after < other.rowCount && other.rows[after].block != block) after++;
    if (after == other.rowCount) return;
    State& state = voice.states[index];
    const State& known = other.states[after++];
    // A reverb of another size has a longer or shorter memory, so each sample keeps its age.
    const int size = state.bufferFrames, knownSize = known.bufferFrames;
    const int shared = size < knownSize ? size : knownSize;
    state.head = known.head & (size - 1);
    for (int line = 0; line < bufferCountOf(voice.rows[index]); line++) {
      for (int ago = 1; ago <= shared; ago++) {
        state.buffer[line * size + ((state.head - ago) & (size - 1))] =
            known.buffer[line * knownSize + ((known.head - ago) & (knownSize - 1))];
      }
    }
    copy(state.sides[0], known.sides[0], SIDES * 4);
    state.turns = known.turns;
  }
}

}  // namespace

int composer_recipe_bytes(const float* program, int values, float sampleRate) {
  const Needs needs = needsOf(program, values, sampleRate);
  return needs.isGood ? static_cast<int>(sizeof(RecipeVoice) + needs.frames * sizeof(float)) : 0;
}

void composer_recipe_start(RecipeVoice* place, const float* program, float sampleRate) {
  RecipeVoice& voice = *new (InPlace{}, place) RecipeVoice{};
  voice.sampleRate = sampleRate;
  voice.rowCount = static_cast<int>(program[0]);
  voice.heard = static_cast<int>(program[1]);
  for (int index = 0; index < voice.rowCount; index++) voice.rows[index] = readRow(program, index);
  const Needs needs = needsOf(program, PROGRAM_HEADER + voice.rowCount * ROW_VALUES, sampleRate);
  voice.lineCount = needs.lines;
  voice.lineFrames = lineFrames(sampleRate);
  voice.memory = reinterpret_cast<float*>(place + 1);
  voice.memoryFrames = needs.frames;
  voice.knobStep = onePoleStep(1 / (TAU * KNOB_SECONDS), sampleRate);
  clear(voice);
}

void composer_recipe_carry(RecipeVoice* voice, const RecipeVoice* other) {
  // Its memory is laid out in another way.
  if (voice->sampleRate != other->sampleRate) return;
  if (isSameRecipe(*voice, *other)) return goOnFrom(*voice, *other);
  const int lines = voice->lineCount < other->lineCount ? voice->lineCount : other->lineCount;
  for (int line = 0; line < lines; line++) {
    for (int side = 0; side < SIDES; side++) {
      copy(voice->lines[line].sides[side], other->lines[line].sides[side], voice->lineFrames);
    }
  }
  voice->head = other->head;
  voice->frame = other->frame;
  carryBuffers(*voice, *other, REVERB);
  carryBuffers(*voice, *other, PITCH);
}

void composer_recipe_process(
    RecipeVoice* place, const float* knobs, const float* input, float* output, int frames, double songFrame,
    double framesPerBeat) {
  RecipeVoice& voice = *place;
  const bool isMoving = songFrame >= 0;
  const double difference = songFrame - voice.frame;
  if (isMoving && (difference > 0.5 || difference < -0.5)) {
    voice.frame = songFrame;
    voice.hasJumped = true;
  }
  if (framesPerBeat != voice.framesPerBeat) {
    voice.framesPerBeat = framesPerBeat;
    voice.hasJumped = true;
  }
  voice.noiseTarget = isMoving ? 1 : 0;
  for (int knob = 0; knob < MAX_KNOBS; knob++) {
    voice.knobTargets[knob] = isWithin(knobs[knob], -MAX_NUMBER, MAX_NUMBER) ? knobs[knob] : 0;
    if (!voice.hasStarted) voice.knobs[knob] = voice.knobTargets[knob];
  }
  if (!voice.hasStarted) voice.noise = voice.noiseTarget;

  for (int done = 0; done < frames;) {
    // Chunks begin at the same places in the song, so that nobody hears how long the blocks are.
    const int into = static_cast<int>(floorOf(voice.frame) & (CHUNK - 1));
    const int count = CHUNK - into < frames - done ? CHUNK - into : frames - done;
    for (int side = 0; side < SIDES; side++) {
      for (int i = 0; i < count; i++) voice.signals[0][side][i] = clamp(keepSound(input[side * frames + done + i]), -8, 8);
    }
    for (int index = 1; index < voice.rowCount; index++) runRow(voice, index, count);
    finish(voice, output + done, frames, count);
    for (int i = 0; i < count; i++) {
      voice.noise += (voice.noiseTarget - voice.noise) * voice.knobStep;
      for (int knob = 0; knob < MAX_KNOBS; knob++) {
        voice.knobs[knob] += (voice.knobTargets[knob] - voice.knobs[knob]) * voice.knobStep;
      }
    }
    for (int knob = 0; knob < MAX_KNOBS; knob++) {
      const float target = voice.knobTargets[knob], left = target - voice.knobs[knob];
      // Closer than that, a step would be too small to count.
      const float near = 5e-5f * (target < 0 ? -target : target) + 1e-7f;
      if (left < near && left > -near) voice.knobs[knob] = target;
    }
    if (voice.noiseTarget == 0 && voice.noise < 1e-6f) voice.noise = 0;
    voice.head = (voice.head + count) & (voice.lineFrames - 1);
    voice.frame += count;
    voice.hasStarted = true;
    voice.hasJumped = false;
    done += count;
  }
}

}  // namespace composer
