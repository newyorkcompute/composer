// Plays a steady tone from a pretend microphone into a LiveInput, in simulated time, and says what
// came out as one line of JSON.
//
//   live-input-test INPUT_RATE INPUT_FRAMES OUTPUT_FRAMES DRIFT JITTER_MS STALL_MS
//
// DRIFT is how much faster the microphone's clock runs, such as 0.0002. JITTER is how late a piece
// of its sound can come. After 5 of its 60 seconds, the microphone stalls once for STALL.

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>

#include "../native/live-input.h"

namespace {
constexpr double ENGINE_RATE = 48000;
constexpr double FREQUENCY = 441;
constexpr float LEVEL = 0.5f;
constexpr double SECONDS = 60;
constexpr double STALL_AT = 5;
}  // namespace

int main(int argc, char** argv) {
  if (argc != 7) return 2;
  const double inputRate = std::atof(argv[1]);
  const int inputFrames = std::atoi(argv[2]);
  const int outputFrames = std::atoi(argv[3]);
  const double drift = std::atof(argv[4]);
  const double jitter = std::atof(argv[5]) / 1000;
  const double stall = std::atof(argv[6]) / 1000;
  const double turn = 2 * std::acos(-1.0) * FREQUENCY / inputRate;

  composer::LiveInput input(ENGINE_RATE);
  // Another microphone before this one, which used both sides.
  const std::vector<float> loud(480, LEVEL);
  std::vector<float> unheard(480);
  input.begin(ENGINE_RATE);
  for (int piece = 0; piece < 50; piece += 1) {
    input.write(loud.data(), loud.data(), 480);
    input.read(unheard.data(), unheard.data(), 480);
  }
  input.begin(inputRate);
  std::vector<float> left(static_cast<size_t>(inputFrames)), right(left.size());
  std::vector<float> outLeft(static_cast<size_t>(outputFrames)), outRight(outLeft.size());

  long long written = 0;
  unsigned random = 1;
  double nextWrite = 0;
  double lastWrite = 0;
  const auto planWrite = [&] {
    random = random * 1103515245u + 12345u;
    const double late = jitter * ((random >> 16) % 1000) / 1000;
    const double due = static_cast<double>(written + inputFrames) / (inputRate * (1 + drift));
    const bool isStalled = due >= STALL_AT && due < STALL_AT + stall;
    nextWrite = std::max(lastWrite, (isStalled ? STALL_AT + stall : due) + late);
  };
  planWrite();

  // A sine bends by a fixed share of its own height from one frame to the next.
  const double engineTurn = 2 * std::acos(-1.0) * FREQUENCY / ENGINE_RATE;
  const double bend = 2 - 2 * std::cos(engineTurn);
  float before[2] = {0, 0};
  double worst = 0, waiting = 0, peakLeft = 0, peakRight = 0, rightFrom = -1;
  int breaks = 0;
  long long lastBreak = -1000, frame = 0;
  for (; frame < SECONDS * ENGINE_RATE; frame += outputFrames) {
    const double now = static_cast<double>(frame) / ENGINE_RATE;
    while (nextWrite <= now) {
      for (int index = 0; index < inputFrames; index += 1) {
        left[static_cast<size_t>(index)] = LEVEL * static_cast<float>(std::sin(turn * static_cast<double>(written + index)));
      }
      input.write(left.data(), right.data(), inputFrames);
      written += inputFrames;
      lastWrite = nextWrite;
      planWrite();
    }
    if (now > SECONDS - 1) waiting = std::max(waiting, input.waiting() / inputRate);
    input.read(outLeft.data(), outRight.data(), outputFrames);
    for (int index = 0; index < outputFrames; index += 1) {
      const float sample = outLeft[static_cast<size_t>(index)];
      // The other one has died away by then.
      if (now > 0.1 && rightFrom < 0 && std::fabs(outRight[static_cast<size_t>(index)]) > 0.9f * LEVEL) rightFrom = now;
      if (now > 1) {
        const double off = std::fabs(sample - 2 * before[1] + before[0] + bend * before[1]);
        worst = std::max(worst, off);
        if (off > 1e-3) {
          if (frame + index - lastBreak > ENGINE_RATE / 50) breaks += 1;
          lastBreak = frame + index;
        }
        peakLeft = std::max<double>(peakLeft, std::fabs(sample));
        peakRight = std::max<double>(peakRight, std::fabs(outRight[static_cast<size_t>(index)]));
      }
      before[0] = before[1];
      before[1] = sample;
    }
  }
  std::printf(
      "{\"waitingMs\":%.3f,\"breaks\":%d,\"lastBreakSeconds\":%.3f,\"roughness\":%.6f,\"left\":%.4f,\"right\":%.4f,\"rightFromSeconds\":%.3f}\n",
      waiting * 1000, breaks, static_cast<double>(lastBreak) / ENGINE_RATE, worst, peakLeft, peakRight,
      rightFrom);
  return 0;
}
