// Composer's sound, in a process of its own. The app writes commands to standard input, and reads
// a line of JSON about 60 times a second from standard output. It ends when the app does.
//
//   composer-engine --output=speakers   Plays through the current output device, or a chosen one.
//   composer-engine --output=muted      The same, but silent.
//   composer-engine --output=clock      Runs in real time without a device.
//     --rest-after=SECONDS             Lets go of the device after this much silence, 30 by default.
//   composer-engine --offline           Makes sound only when told to render, and writes that to
//                                       standard output, as 32-bit floats, left and right in turn.
//   composer-engine --list-plugins FILE   Only says which plugins there are in a VST3 file, as one
//                                       line of JSON.

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <functional>
#include <optional>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

#include <unistd.h>

#include "commands.h"
#include "input.h"
#include "output.h"
#include "platform.h"

using namespace composer;

namespace {

constexpr int STATUSES_PER_REFRESH = 60;
/// Speakers that start playing what their own microphone hears howl at once.
constexpr int STATUSES_PER_HOWL_CHECK = 6;
constexpr double REST_AFTER_SECONDS = 30;
/// About -80 dB, which nobody hears.
constexpr float AUDIBLE_LEVEL = 1e-4f;
/// More than the app ever sends at once.
constexpr uint32_t MAX_MESSAGE_BYTES = 256u << 20;

/// What `--list-plugins` ends with, as in `WRONG_PROCESSOR_EXIT_CODE` in status.ts.
constexpr int WRONG_PROCESSOR_EXIT_CODE = 3;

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

/// Writes a list, with commas between its items.
template <typename Item>
void writeList(const std::vector<Item>& items, const std::function<void(const Item&)>& write) {
  std::fputs("[", replies);
  const char* separator = "";
  for (const auto& item : items) {
    std::fputs(separator, replies);
    write(item);
    separator = ",";
  }
  std::fputs("]", replies);
}

void writeStatus(Engine& engine, bool isResting, const char* input, const std::vector<SpectrumReport>& spectra) {
  const auto position = engine.position();
  std::fprintf(
      replies,
      "{\"position\":{\"play\":%u,\"revision\":%u,\"isPlaying\":%s,\"startFrame\":%.3f,"
      "\"startsAtMs\":%.3f},\"isResting\":%s",
      position.play, position.revision, position.isPlaying ? "true" : "false", position.startFrame,
      position.startsAtMs, isResting ? "true" : "false");
  if (input) std::fprintf(replies, ",\"input\":\"%s\"", input);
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
  if (!spectra.empty()) {
    std::fputs(",\"spectra\":", replies);
    writeList<SpectrumReport>(spectra, [](const SpectrumReport& report) {
      std::fprintf(replies, "{\"deviceId\":%u,\"levels\":\"", report.deviceId);
      writeBase64(report.levels);
      std::fputs("\"}", replies);
    });
  }
  std::fprintf(replies, "}\n");
  std::fflush(replies);
}

void writeQuoted(const std::string& text) {
  std::fputs("\"", replies);
  writeText(text);
  std::fputs("\"", replies);
}

void writeSetting(const PluginSetting& setting) {
  std::fprintf(replies, "{\"id\":%u,\"name\":", setting.id);
  writeQuoted(setting.name);
  std::fputs(",\"units\":", replies);
  writeQuoted(setting.units);
  std::fprintf(replies, ",\"value\":%.9f,\"text\":", setting.value);
  writeQuoted(setting.text);
  std::fputs("}", replies);
}

/// Nothing if there are none.
void writeKnobs(const char* name, const std::vector<KnobNews::Value>& knobs) {
  if (knobs.empty()) return;
  std::fputs(name, replies);
  writeList<KnobNews::Value>(
      knobs, [](const auto& knob) { std::fprintf(replies, "{\"id\":%u,\"value\":%.17g}", knob.id, knob.value); });
}

void writePluginReport(const PluginReport& report) {
  const auto& [id, problem, isLoaded, latencySeconds, tailSeconds, hasSidechain, isChanging, state, knobs, settings, texts] = report;
  std::fprintf(replies, "{\"id\":%u,", id);
  if (!problem.empty()) {
    std::fprintf(replies, "\"isLoaded\":%s,\"problem\":", isLoaded ? "true" : "false");
    writeQuoted(problem);
  } else if (latencySeconds) {
    std::fprintf(replies, "\"latencySeconds\":%.9f", *latencySeconds);
  } else if (tailSeconds) {
    std::fprintf(replies, "\"tailSeconds\":%.9f", *tailSeconds);
  } else if (hasSidechain) {
    std::fputs("\"hasSidechain\":true", replies);
  } else if (isChanging) {
    std::fputs("\"isChanging\":true", replies);
  } else if (settings) {
    std::fputs("\"settings\":", replies);
    writeList<PluginSetting>(*settings, writeSetting);
  } else if (texts) {
    std::fputs("\"texts\":", replies);
    writeList<std::vector<std::string>>(
        *texts, [](const auto& setting) { writeList<std::string>(setting, writeQuoted); });
  } else {
    std::fputs("\"state\":\"", replies);
    writeBase64(state);
    std::fputs("\"", replies);
    writeKnobs(",\"turned\":", knobs.turned);
    writeKnobs(",\"knobs\":", knobs.all);
  }
  std::fputs("}", replies);
}

/// Both sides in turn.
std::vector<float> render(Engine& engine, const std::vector<char>& payload) {
  uint32_t frames = 0;
  if (payload.size() != sizeof(frames)) throw std::runtime_error("cannot render");
  std::memcpy(&frames, payload.data(), sizeof(frames));
  std::vector<float> samples;
  samples.reserve(2 * size_t{frames});
  std::vector<float> left(MAX_BLOCK_FRAMES), right(MAX_BLOCK_FRAMES);
  for (uint32_t done = 0; done < frames; done += MAX_BLOCK_FRAMES) {
    const int count = static_cast<int>(std::min<uint32_t>(MAX_BLOCK_FRAMES, frames - done));
    engine.render(left.data(), right.data(), count, 0);
    for (int frame = 0; frame < count; frame += 1) {
      samples.push_back(left[frame]);
      samples.push_back(right[frame]);
    }
    engine.collect();
  }
  return samples;
}

/// Hands each message to `handle` until the input ends or a message makes no sense. `handle` and
/// `tick` run on the main thread, where plugins insist on being too.
int runMessages(
    const std::function<void(Commands::Type, const std::vector<char>&)>& handle,
    std::function<void()> tick) {
  int exitCode = 0;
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
          if (!isEnding && problem.empty()) handle(type, payload);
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
  runMainLoop(std::move(tick));
  input.join();
  return exitCode;
}

/// Plays the engine, and stops asking it for sound once nothing has happened for a while. macOS
/// keeps the computer awake for as long as any program has its output running, even in silence.
class Player {
 public:
  Player(Engine& engine, const std::string& outputName, double restAfterSeconds)
      : engine_(engine), hasDevices_(outputName != "clock"), restAfter_(restAfterSeconds) {
    const auto render = [this](float* left, float* right, int frames, double heardAtMs) {
      engine_.render(left, right, frames, heardAtMs);
      const auto isAudible = [](float sample) { return std::fabs(sample) > AUDIBLE_LEVEL; };
      if (std::any_of(left, left + frames, isAudible) || std::any_of(right, right + frames, isAudible)) {
        hasSounded_.store(true, std::memory_order_relaxed);
      }
    };
    output_ = hasDevices_ ? openSpeakers(engine.sampleRate(), outputName == "muted", render)
                          : openClock(engine.sampleRate(), render);
    output_->start();
  }

  void choose(const std::string& device) {
    output_->choose(device);
    preventHowl();
  }

  /// Hear the microphone with this name, or none.
  void listen(const std::optional<std::string>& device) {
    input_.reset();
    inputState_ = nullptr;
    // With a guitar or a microphone elsewhere, someone may want to hear it through the speakers.
    hadOwnSpeakers_ = output_->isBuiltIn();
    if (device) {
      try {
        input_ = hasDevices_ ? openMicrophone(*device, engine_.input()) : openTone(engine_.input());
        inputState_ = "heard";
        wake();
      } catch (const std::runtime_error& error) {
        loseInput("missing", error.what());
      }
      preventHowl();
    }
    output_->hurry(input_ != nullptr);
  }

  /// Headphones may be unplugged at any time, which nobody means to play a microphone out loud.
  void preventHowl() {
    if (!input_) return;
    const bool hasOwnSpeakers = output_->isBuiltIn();
    if (hasOwnSpeakers && (!hadOwnSpeakers_ || input_->isBuiltIn())) loseInput("howls", "the speakers would howl");
    hadOwnSpeakers_ = hasOwnSpeakers;
  }

  /// "heard", "missing" or "howls", or null if nobody asked for a microphone.
  const char* inputState() const { return inputState_; }

  /// Something may be about to sound.
  void wake() {
    usedAt_ = Clock::now();
    if (!isResting_) return;
    output_->start();
    isResting_ = false;
  }

  void restIfUnused(bool isInUse) {
    if (isResting_) return;
    isInUse = isInUse || input_;
    if (hasSounded_.exchange(false, std::memory_order_relaxed) || isInUse || engine_.position().isPlaying) {
      usedAt_ = Clock::now();
    }
    if (Clock::now() - usedAt_ < restAfter_) return;
    output_->stop();
    isResting_ = true;
  }

  void refresh() {
    if (!isResting_) output_->refresh();
    if (!input_) return;
    try {
      input_->refresh();
    } catch (const std::runtime_error& error) {
      loseInput("missing", error.what());
    }
  }

  bool isResting() const { return isResting_; }

 private:
  using Clock = std::chrono::steady_clock;

  void loseInput(const char* state, const char* reason) {
    std::fprintf(stderr, "composer-engine: the microphone isn't heard: %s\n", reason);
    input_.reset();
    inputState_ = state;
    output_->hurry(false);
  }

  Engine& engine_;
  const bool hasDevices_;
  const std::chrono::duration<double> restAfter_;
  Clock::time_point usedAt_ = Clock::now();
  bool isResting_ = false;
  std::atomic<bool> hasSounded_{false};
  /// Last, so that it stops before the rest goes.
  std::unique_ptr<Output> output_;
  /// Null while nobody wants to hear it, or it can't be.
  std::unique_ptr<Input> input_;
  const char* inputState_ = nullptr;
  /// Whether the computer's own speakers played at the last look.
  bool hadOwnSpeakers_ = false;
};

int runLive(const std::string& outputName, double restAfterSeconds) {
  Commands commands(false);
  std::unique_ptr<Player> player;

  const auto handle = [&](Commands::Type type, const std::vector<char>& payload) {
    if (type == Commands::Type::SET_OUTPUT && player) {
      player->choose({payload.begin(), payload.end()});
      return;
    }
    if (type == Commands::Type::SET_INPUT && player) {
      // Whether there is one, then its name.
      if (payload.empty()) throw std::runtime_error("no input given");
      player->listen(payload[0] ? std::optional(std::string(payload.begin() + 1, payload.end())) : std::nullopt);
      return;
    }
    commands.run(type, payload);
    if (player) player->wake();
    else if (auto* engine = commands.engine()) {
      player = std::make_unique<Player>(*engine, outputName, restAfterSeconds);
    }
  };

  int count = 0;
  const auto tick = [&] {
    auto* engine = commands.engine();
    if (!engine || !player) return;
    engine->collect();
    // Someone may play a plugin from its own window, which only the plugin knows about.
    player->restIfUnused(commands.hasPluginWindow());
    if (count % STATUSES_PER_REFRESH == 0) player->refresh();
    if (count % STATUSES_PER_HOWL_CHECK == 0) player->preventHowl();
    count += 1;
    // First, so that by the time a song is heard, the app knows which of its plugins are missing.
    for (const auto& report : commands.takePluginReports()) {
      std::fputs("{\"plugin\":", replies);
      writePluginReport(report);
      std::fputs("}\n", replies);
    }
    writeStatus(*engine, player->isResting(), player->inputState(), commands.takeSpectra());
  };
  const int exitCode = runMessages(handle, tick);
  player.reset();
  return exitCode;
}

/// Answers each message with a line about it, and then with the samples if it asked for any.
int runOffline() {
  Commands commands(true);
  const auto handle = [&](Commands::Type type, const std::vector<char>& payload) {
    std::vector<float> samples;
    if (type == Commands::Type::RENDER && commands.engine()) samples = render(*commands.engine(), payload);
    else commands.run(type, payload);

    std::fputs("{\"plugins\":[", replies);
    const char* separator = "";
    for (const auto& report : commands.takePluginReports()) {
      std::fputs(separator, replies);
      writePluginReport(report);
      separator = ",";
    }
    std::fprintf(replies, "],\"frames\":%zu}\n", samples.size() / 2);
    if (!samples.empty()) std::fwrite(samples.data(), sizeof(float), samples.size(), replies);
    std::fflush(replies);
  };
  return runMessages(handle, [] {});
}

/// Nothing if it isn't a positive number of seconds.
std::optional<double> readRestAfter(const std::string& option) {
  const std::string name = "--rest-after=";
  if (option.rfind(name, 0) != 0) return {};
  const char* text = option.c_str() + name.size();
  char* end = nullptr;
  const double seconds = std::strtod(text, &end);
  if (end == text || *end != '\0' || !std::isfinite(seconds) || seconds <= 0) return {};
  return seconds;
}

[[noreturn]] void listPlugins(const std::string& path) {
  int exitCode = 0;
  try {
    writeList<PluginClass>(listPluginClasses(path), [](const PluginClass& found) {
      std::fprintf(replies, "{\"classId\":\"%s\",\"name\":", found.id.c_str());
      writeQuoted(found.name);
      std::fprintf(replies, ",\"kind\":\"%s\"}", found.kind == PluginKind::INSTRUMENT ? "instrument" : "effect");
    });
    std::fputs("\n", replies);
    std::fflush(replies);
  } catch (const std::exception& error) {
    std::fprintf(stderr, "composer-engine: %s\n", error.what());
    exitCode = dynamic_cast<const WrongProcessor*>(&error) ? WRONG_PROCESSOR_EXIT_CODE : 1;
  }
  // Without the usual farewell, in which some plugins crash.
  std::_Exit(exitCode);
}

}  // namespace

int main(int argc, char** argv) {
  const std::string option = argc > 1 ? argv[1] : "";
  keepRepliesApart();
  if (option == "--list-plugins" && argc == 3) listPlugins(argv[2]);
  if (option == "--offline") return runOffline();
  if (option == "--output=speakers" || option == "--output=muted" || option == "--output=clock") {
    const auto restAfter = argc > 2 ? readRestAfter(argv[2]) : std::optional(REST_AFTER_SECONDS);
    if (restAfter) return runLive(option.substr(9), *restAfter);
  }
  std::fprintf(stderr, "usage: composer-engine --output=speakers|muted|clock [--rest-after=SECONDS] or --offline\n"
               "       composer-engine --list-plugins FILE\n");
  return 2;
}
