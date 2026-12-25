// Composer's sound, in a process of its own. The app writes commands to standard input, and reads
// a line of JSON about 60 times a second from standard output. It ends when the app does.
//
//   composer-engine --output=speakers   Plays through the current output device.
//   composer-engine --output=muted      The same, but silent.
//   composer-engine --output=clock      Runs in real time without a device.
//   composer-engine --offline           Makes sound only when told to render, and writes that to
//                                       standard output, as 32-bit floats, left and right in turn.
//   composer-engine --is-instrument PLUGIN   Only says, with its exit code, whether it can play notes
//                                       through that VST3 plugin.

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <exception>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include <unistd.h>

#include "commands.h"
#include "output.h"
#include "platform.h"

using namespace composer;

namespace {

constexpr int STATUSES_PER_REFRESH = 60;
/// More than the app ever sends at once.
constexpr uint32_t MAX_MESSAGE_BYTES = 256u << 20;

/// The app reads this. Plugins may print to the usual output, which goes to the errors instead.
std::FILE* replies = nullptr;

void keepRepliesApart() {
  replies = fdopen(dup(STDOUT_FILENO), "w");
  dup2(STDERR_FILENO, STDOUT_FILENO);
}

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
  std::fprintf(
      replies,
      "{\"position\":{\"play\":%u,\"revision\":%u,\"isPlaying\":%s,\"startFrame\":%.3f,"
      "\"startsAtMs\":%.3f}",
      position.play, position.revision, position.isPlaying ? "true" : "false", position.startFrame,
      position.startsAtMs);
  if (auto* meters = engine.meters()) {
    std::fprintf(replies, ",\"levels\":{\"revision\":%u,\"peaks\":[", meters->revision);
    const char* separator = "";
    for (auto& channel : meters->channels) {
      std::fprintf(
      replies,
          "%s[%.5f,%.5f]", separator, channel.left.exchange(0), channel.right.exchange(0));
      separator = ",";
    }
    std::fprintf(replies, "]}");
  }
  std::fprintf(replies, "}\n");
  std::fflush(replies);
}

void writeText(const std::string& text) {
  for (const char letter : text) {
    const auto code = static_cast<unsigned char>(letter);
    if (letter == '"' || letter == '\\') std::fprintf(replies, "\\%c", letter);
    else if (code < 0x20) std::fputc(' ', replies);
    else std::fputc(letter, replies);
  }
}

void writeBase64(const std::vector<char>& bytes) {
  constexpr char DIGITS[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (size_t at = 0; at < bytes.size(); at += 3) {
    const size_t count = std::min<size_t>(3, bytes.size() - at);
    uint32_t word = 0;
    for (size_t index = 0; index < 3; index += 1) {
      word = word << 8 | (index < count ? static_cast<unsigned char>(bytes[at + index]) : 0u);
    }
    for (size_t digit = 0; digit < 4; digit += 1) {
      std::fputc(digit <= count ? DIGITS[word >> (18 - 6 * digit) & 63] : '=', replies);
    }
  }
}

void writePluginReports(Commands& commands) {
  for (const auto& [id, news] : commands.takePluginReports()) {
    std::fprintf(replies, "{\"plugin\":{\"id\":%u,", id);
    if (const auto* state = std::get_if<PluginState>(&news)) {
      std::fputs("\"state\":\"", replies);
      writeBase64(state->bytes);
      std::fputs("\"", replies);
    } else if (const auto* latency = std::get_if<PluginLatency>(&news)) {
      std::fprintf(replies, "\"latencySeconds\":%.9f", latency->seconds);
    } else {
      const auto& [text, isLoaded] = std::get<PluginProblem>(news);
      std::fprintf(replies, "\"isLoaded\":%s,\"problem\":\"", isLoaded ? "true" : "false");
      writeText(text);
      std::fputs("\"", replies);
    }
    std::fputs("}}\n", replies);
  }
  std::fflush(replies);
}

void renderToReplies(Commands& commands, const std::vector<char>& payload) {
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
      std::fwrite(both, sizeof(both), 1, replies);
    }
    engine.collect();
  }
}

int runLive(const std::string& outputName) {
  // Used only on the main thread, where plugins insist on being too.
  Commands commands;
  std::unique_ptr<Output> output;
  int exitCode = 0;

  const auto run = [&](Commands::Type type, const std::vector<char>& payload) {
    commands.run(type, payload);
    if (output || !commands.engine()) return;
    auto& engine = *commands.engine();
    const auto render = [&engine](float* left, float* right, int frames, double heardAtMs) {
      engine.render(left, right, frames, heardAtMs);
    };
    output = outputName == "clock"
                 ? openClock(engine.sampleRate(), render)
                 : openSpeakers(engine.sampleRate(), outputName == "muted", render);
  };

  std::thread input([&] {
    bool isEnding = false;
    while (!isEnding) {
      Commands::Type type;
      std::vector<char> payload;
      std::string problem;
      try {
        isEnding = !readMessage(type, payload);
      } catch (const std::exception& error) {
        problem = error.what();
      }
      runOnMain([&] {
        try {
          if (!isEnding && problem.empty()) run(type, payload);
        } catch (const std::exception& error) {
          problem = error.what();
        }
        if (!problem.empty()) {
          std::fprintf(stderr, "composer-engine: %s\n", problem.c_str());
          exitCode = 1;
          isEnding = true;
        }
        if (isEnding) endMainLoop();
      });
    }
  });

  int count = 0;
  runMainLoop([&] {
    auto* engine = commands.engine();
    if (!engine) return;
    engine->collect();
    if (output && count % STATUSES_PER_REFRESH == 0) output->refresh();
    count += 1;
    // First, so that by the time a song is heard, the app knows which of its plugins are missing.
    writePluginReports(commands);
    writeStatus(*engine);
  });
  input.join();
  output.reset();
  return exitCode;
}

int runOffline() {
  try {
    Commands commands;
    Commands::Type type;
    std::vector<char> payload;
    while (readMessage(type, payload)) {
      if (type == Commands::Type::RENDER) renderToReplies(commands, payload);
      else commands.run(type, payload);
      for (const auto& report : commands.takePluginReports()) {
        const auto* problem = std::get_if<PluginProblem>(&report.news);
        if (problem) throw std::runtime_error(problem->text);
      }
    }
    std::fflush(replies);
    return 0;
  } catch (const std::exception& error) {
    std::fprintf(stderr, "composer-engine: %s\n", error.what());
    return 1;
  }
}

/// Answers with the exit code, since that is also how a crash shows.
int isInstrument(const std::string& path) {
  try {
    return isInstrumentPlugin(path) ? 0 : 1;
  } catch (const std::exception& error) {
    std::fprintf(stderr, "composer-engine: %s\n", error.what());
    return 1;
  }
}

}  // namespace

int main(int argc, char** argv) {
  const std::string option = argc > 1 ? argv[1] : "";
  keepRepliesApart();
  if (option == "--is-instrument" && argc == 3) return isInstrument(argv[2]);
  if (option == "--offline") return runOffline();
  if (option == "--output=speakers" || option == "--output=muted" || option == "--output=clock") {
    return runLive(option.substr(9));
  }
  std::fprintf(stderr, "usage: composer-engine --output=speakers|muted|clock or --offline\n"
               "       composer-engine --is-instrument PLUGIN\n");
  return 2;
}
