// Composer's sound, in a process of its own. The app writes commands to standard input, and reads
// a line of JSON about 60 times a second from standard output. It ends when the app does.
//
//   composer-engine --output=speakers   Plays through the current output device.
//   composer-engine --output=muted      The same, but silent.
//   composer-engine --output=clock      Runs in real time without a device.
//   composer-engine --offline           Makes sound only when told to render, and writes that to
//                                       standard output, as 32-bit floats, left and right in turn.

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstring>
#include <exception>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include "commands.h"
#include "output.h"

using namespace composer;

namespace {

constexpr auto STATUS_INTERVAL = std::chrono::milliseconds(16);
constexpr int STATUSES_PER_REFRESH = 60;
/// More than the app ever sends at once.
constexpr uint32_t MAX_MESSAGE_BYTES = 256u << 20;

/// False at the end of the input.
bool readMessage(Commands::Type& type, std::vector<char>& payload) {
  uint32_t header[2];
  if (std::fread(header, sizeof(header), 1, stdin) != 1) return false;
  if (header[1] > MAX_MESSAGE_BYTES) throw std::runtime_error("message too long");
  type = static_cast<Commands::Type>(header[0]);
  payload.resize(header[1]);
  return payload.empty() || std::fread(payload.data(), payload.size(), 1, stdin) == 1;
}

void writeStatus(Engine& engine) {
  const auto position = engine.position();
  std::printf(
      "{\"position\":{\"play\":%u,\"revision\":%u,\"isPlaying\":%s,\"startFrame\":%.3f,"
      "\"startsAtMs\":%.3f}",
      position.play, position.revision, position.isPlaying ? "true" : "false", position.startFrame,
      position.startsAtMs);
  if (auto* meters = engine.meters()) {
    std::printf(",\"levels\":{\"revision\":%u,\"peaks\":[", meters->revision);
    const char* separator = "";
    for (auto& channel : meters->channels) {
      std::printf(
          "%s[%.5f,%.5f]", separator, channel.left.exchange(0), channel.right.exchange(0));
      separator = ",";
    }
    std::printf("]}");
  }
  std::printf("}\n");
  std::fflush(stdout);
}

void renderToStdout(Commands& commands, const std::vector<char>& payload) {
  uint32_t frames = 0;
  if (!commands.engine() || payload.size() != sizeof(frames)) throw std::runtime_error("cannot render");
  std::memcpy(&frames, payload.data(), sizeof(frames));
  auto& engine = *commands.engine();
  std::vector<float> left(MAX_BLOCK_FRAMES), right(MAX_BLOCK_FRAMES);
  for (uint32_t done = 0; done < frames; done += MAX_BLOCK_FRAMES) {
    const int count = static_cast<int>(std::min<uint32_t>(MAX_BLOCK_FRAMES, frames - done));
    engine.render(left.data(), right.data(), count, 0);
    for (int frame = 0; frame < count; frame += 1) {
      const float both[2] = {left[frame], right[frame]};
      std::fwrite(both, sizeof(both), 1, stdout);
    }
    engine.collect();
  }
}

int runLive(const std::string& outputName) {
  Commands commands;
  std::unique_ptr<Output> output;
  std::mutex mutex;
  std::condition_variable ended;
  bool isEnding = false;

  // Everything outside the audio thread takes turns, so the engine sees one control thread.
  std::thread status([&] {
    std::unique_lock lock(mutex);
    for (int count = 0; !ended.wait_for(lock, STATUS_INTERVAL, [&] { return isEnding; }); count += 1) {
      auto* engine = commands.engine();
      if (!engine) continue;
      engine->collect();
      if (output && count % STATUSES_PER_REFRESH == 0) output->refresh();
      writeStatus(*engine);
    }
  });

  int exitCode = 0;
  try {
    Commands::Type type;
    std::vector<char> payload;
    while (readMessage(type, payload)) {
      std::scoped_lock lock(mutex);
      commands.run(type, payload);
      if (output || !commands.engine()) continue;
      auto& engine = *commands.engine();
      const auto render = [&engine](float* left, float* right, int frames, double heardAtMs) {
        engine.render(left, right, frames, heardAtMs);
      };
      output = outputName == "clock"
                   ? openClock(engine.sampleRate(), render)
                   : openSpeakers(engine.sampleRate(), outputName == "muted", render);
    }
  } catch (const std::exception& error) {
    std::fprintf(stderr, "composer-engine: %s\n", error.what());
    exitCode = 1;
  }
  {
    std::scoped_lock lock(mutex);
    isEnding = true;
  }
  ended.notify_all();
  status.join();
  output.reset();
  return exitCode;
}

int runOffline() {
  try {
    Commands commands;
    Commands::Type type;
    std::vector<char> payload;
    while (readMessage(type, payload)) {
      if (type == Commands::Type::RENDER) renderToStdout(commands, payload);
      else commands.run(type, payload);
    }
    return 0;
  } catch (const std::exception& error) {
    std::fprintf(stderr, "composer-engine: %s\n", error.what());
    return 1;
  }
}

}  // namespace

int main(int argc, char** argv) {
  const std::string option = argc == 2 ? argv[1] : "";
  if (option == "--offline") return runOffline();
  if (option == "--output=speakers" || option == "--output=muted" || option == "--output=clock") {
    return runLive(option.substr(9));
  }
  std::fprintf(stderr, "usage: composer-engine --output=speakers|muted|clock or --offline\n");
  return 2;
}
