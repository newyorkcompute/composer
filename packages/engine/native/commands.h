#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

#include "engine.h"

namespace composer {

/// What the app needs to know about a plugin: that it could not do something, or its new settings.
struct PluginReport {
  uint32_t id;
  std::string problem;
  /// Whether it can play in spite of its problem.
  bool isLoaded;
  std::vector<char> state;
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
    REMOVE_PLUGIN,
    OPEN_PLUGIN,
  };

  /// Throws std::runtime_error if a message makes no sense.
  void run(Type type, const std::vector<char>& payload);

  /// Null until the app has said which sample rate to use.
  Engine* engine() { return engine_.get(); }

  /// What has happened to the plugins since the last call.
  std::vector<PluginReport> takePluginReports();

 private:
  class Reader;

  Engine& ready();
  std::shared_ptr<Audio>& findAudio(uint32_t id);
  AudioRef useAudio(uint32_t id);
  void addPlugin(Reader& reader);
  void openPlugin(Reader& reader);
  std::shared_ptr<Instrument> findPlugin(uint32_t id);
  void setScore(Reader& reader);

  std::unique_ptr<Engine> engine_;
  std::unordered_map<uint32_t, std::shared_ptr<Audio>> audio_;
  /// Null for a plugin that could not be loaded, whose tracks stay silent.
  std::unordered_map<uint32_t, std::shared_ptr<Instrument>> plugins_;
  std::vector<PluginReport> reports_;
};

}  // namespace composer
