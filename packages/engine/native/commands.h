#pragma once

#include <cstdint>
#include <memory>
#include <unordered_map>
#include <vector>

#include "engine.h"

namespace composer {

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
  };

  /// Throws std::runtime_error if a message makes no sense.
  void run(Type type, const std::vector<char>& payload);

  /// Null until the app has said which sample rate to use.
  Engine* engine() { return engine_.get(); }

 private:
  class Reader;

  Engine& ready();
  std::shared_ptr<Audio>& findAudio(uint32_t id);
  AudioRef useAudio(uint32_t id);
  void setScore(Reader& reader);

  std::unique_ptr<Engine> engine_;
  std::unordered_map<uint32_t, std::shared_ptr<Audio>> audio_;
};

}  // namespace composer
