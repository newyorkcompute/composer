#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>

#include "engine.h"
#include "plugin.h"
#include "sampler.h"

namespace composer {

/// Something a plugin could not do.
struct PluginProblem {
  std::string text;
  /// Whether it can play in spite of this.
  bool isLoaded;
};
struct PluginState {
  std::vector<char> bytes;
};
struct PluginLatency {
  double seconds;
};

/// What the app needs to know about a plugin.
struct PluginReport {
  uint32_t id;
  std::variant<PluginProblem, PluginState, PluginLatency> news;
};

/// Carries out what the app asks for. The messages are written by src/commands.ts.
class Commands {
 public:
  enum class Type : uint32_t {
    CONFIGURE,
    ADD_AUDIO,
    WRITE_AUDIO,
    REMOVE_AUDIO,
    SET_SCORE,
    PLAY,
    STOP,
    /// Only for an engine that runs offline, which carries it out itself.
    RENDER,
    ADD_PLUGIN,
    OPEN_PLUGIN,
    ADD_SYNTH,
    ADD_SAMPLER,
    ADD_SAMPLE,
    REMOVE_INSTRUMENT,
    NOTE_ON,
    NOTE_OFF,
  };

  /// Throws std::runtime_error if a message makes no sense.
  void run(Type type, const std::vector<char>& payload);

  /// Null until the app has said which sample rate to use.
  Engine* engine() { return engine_.get(); }

  /// What has happened to the plugins since the last call.
  std::vector<PluginReport> takePluginReports();

 private:
  class Reader;

  /// What plays the notes of a track, and what it is, if that matters.
  struct LoadedInstrument {
    /// Null for a plugin that could not be loaded, whose tracks stay silent.
    std::shared_ptr<Instrument> instrument;
    Plugin* plugin = nullptr;
    Sampler* sampler = nullptr;
  };

  Engine& ready();
  std::shared_ptr<Audio>& findAudio(uint32_t id);
  AudioRef useAudio(uint32_t id);
  void addPlugin(Reader& reader);
  void openPlugin(Reader& reader);
  void addSynth(Reader& reader);
  void addSample(Reader& reader);
  LoadedInstrument& findInstrument(uint32_t id);
  void setScore(Reader& reader);

  std::unique_ptr<Engine> engine_;
  std::unordered_map<uint32_t, std::shared_ptr<Audio>> audio_;
  std::unordered_map<uint32_t, LoadedInstrument> instruments_;
  std::vector<PluginReport> reports_;
};

}  // namespace composer
