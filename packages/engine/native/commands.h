#pragma once

#include <cstdint>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <unordered_map>
#include <vector>

#include "engine.h"
#include "plugin.h"
#include "plugin-effect.h"
#include "sampler.h"
#include "spectrum.h"

namespace composer {

/// What the app needs to know about a plugin: that it could not do something, how late it sounds
/// and how long it rings on, all that it saves, or an answer about its settings.
struct PluginReport {
  uint32_t id = 0;
  std::string problem = {};
  /// Whether it can play in spite of its problem.
  bool isLoaded = true;
  std::optional<double> latencySeconds = {};
  std::optional<double> tailSeconds = {};
  /// It can listen to another track.
  bool hasSidechain = false;
  /// The user has begun to change it.
  bool isChanging = false;
  std::vector<char> state = {};
  /// Comes with a state that the user has changed.
  KnobNews knobs = {};
  std::optional<std::vector<PluginSetting>> settings = {};
  /// For each setting that was asked about, how it looks at each value.
  std::optional<std::vector<std::vector<std::string>>> texts = {};
};

/// The answer to a question about an EQ's sound. No levels if the song doesn't have that EQ.
struct SpectrumReport {
  uint32_t deviceId = 0;
  std::vector<char> levels = {};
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
    START_OFFLINE,
    LIST_SETTINGS,
    READ_SETTINGS,
    CHANGE_SETTING,
    SAVE_PLUGIN,
    READ_SPECTRUM,
    /// Only for an engine that plays live, which carries it out itself.
    SET_OUTPUT,
    /// The same.
    SET_INPUT,
  };

  explicit Commands(bool isOffline) : isOffline_(isOffline) {}

  /// Throws std::runtime_error if a message makes no sense.
  void run(Type type, const std::vector<char>& payload);

  /// Null until the app has said which sample rate to use.
  Engine* engine() { return engine_.get(); }

  /// What has happened to the plugins since the last call.
  std::vector<PluginReport> takePluginReports();

  bool hasPluginWindow() const;

  /// What was asked for since the last call.
  std::vector<SpectrumReport> takeSpectra();

 private:
  class Reader;

  /// What plays the notes of a track, or an effect, and what it is, if that matters.
  struct LoadedInstrument {
    /// Null for an effect, and for a plugin that could not be loaded, whose tracks stay silent.
    std::shared_ptr<Instrument> instrument;
    Plugin* plugin = nullptr;
    Sampler* sampler = nullptr;
    /// Only for a plugin that is an effect.
    std::shared_ptr<PluginEffect> effect = nullptr;
  };

  Engine& ready();
  std::shared_ptr<Audio>& findAudio(uint32_t id);
  AudioRef useAudio(uint32_t id);
  void addPlugin(Reader& reader);
  void openPlugin(Reader& reader);
  void readSettings(Reader& reader);
  void changeSetting(Reader& reader);
  void addSynth(Reader& reader);
  void addSample(Reader& reader);
  LoadedInstrument& findInstrument(uint32_t id);
  Plugin& findPlugin(uint32_t id);
  Devices readDevices(Reader& reader);
  std::vector<Bus> readBuses(Reader& reader, size_t effectCount);
  void setScore(Reader& reader);

  const bool isOffline_;
  std::unique_ptr<Engine> engine_;
  std::unordered_map<uint32_t, std::shared_ptr<Audio>> audio_;
  std::unordered_map<uint32_t, LoadedInstrument> instruments_;
  std::vector<PluginReport> reports_;
  /// By the id of the EQ. The songs that have it keep it.
  std::unordered_map<uint32_t, std::weak_ptr<Spectrum>> spectra_;
  std::set<uint32_t> wantedSpectra_;
};

}  // namespace composer
