#pragma once

#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "note-source.h"

namespace composer {

/// One of a plugin's knobs, switches or menus.
struct PluginSetting {
  uint32_t id = 0;
  std::string name;
  /// What the plugin says its numbers are in, such as "Hz". Not always right.
  std::string units;
  /// From 0 to 1.
  double value = 0;
  /// How the plugin shows that.
  std::string text;
};

/// Where the user has put knobs, from 0 to 1.
struct KnobNews {
  struct Value {
    uint32_t id;
    double value;
  };
  /// By hand, the latest first.
  std::vector<Value> turned;
  /// All that there are, if something else than a hand has moved them, such as a preset.
  std::vector<Value> all;
};

/// An instrument or an effect made by someone else. An effect gets no notes, and works on the sound
/// that is already in both sides. What it adds to a `NoteSource` belongs to the main thread.
class Plugin : public NoteSource {
 public:
  /// All its settings, in a form only the plugin understands.
  virtual std::vector<char> state() = 0;
  /// Whether the user has begun to change it, once until `takeChange`.
  virtual bool takeStart() = 0;
  /// True once after its settings have changed and then come to rest.
  virtual bool takeChange() = 0;
  /// Which knobs that was about.
  virtual KnobNews takeKnobs() = 0;
  /// How many seconds its sound comes late, once after it loads or that changes. Often it is zero.
  virtual std::optional<double> takeLatency() = 0;
  /// The same for how many seconds it sounds on once its input has ended.
  virtual std::optional<double> takeTail() = 0;

  /// Whether it can listen to another track besides the sound it works on.
  virtual bool hasSidechain() const = 0;
  /// Tell it that it gets one from now on. Some plugins work differently then. Later it may also
  /// hear silence there, since a score that is still fading out can need the sound.
  virtual void startSidechain() = 0;

  /// What someone would set, without what only stands for MIDI controllers.
  virtual std::vector<PluginSetting> settings() = 0;
  /// How the plugin would show a setting at a value from 0 to 1. Empty if it doesn't say.
  virtual std::string settingText(uint32_t id, double value) = 0;
  /// Is heard from the next block on, and only then part of `state`.
  virtual void changeSetting(uint32_t id, double value) = 0;

  /// Shows its own window, or brings it to the front.
  virtual void openWindow(const std::string& title) = 0;
  virtual bool hasWindow() const = 0;
};

enum class PluginKind { INSTRUMENT, EFFECT };

/// Which plugin to load, and how to use it.
struct PluginChoice {
  std::string path;
  /// Which one, as in `PluginClass`. Empty for the first in the file.
  std::string classId;
  PluginKind kind;
};

/// Throws if that isn't a usable plugin. An empty state leaves it as it comes. Offline, it may take
/// as long as it needs for each block.
std::unique_ptr<Plugin> loadPlugin(
    const PluginChoice& choice, double sampleRate, bool isOffline, const std::vector<char>& state);

/// One of the plugins in a file, which can hold many.
struct PluginClass {
  /// Its id in hexadecimal.
  std::string id;
  std::string name;
  PluginKind kind;
};

/// Doesn't start any of them, but does run some of their code, so ask in a process that may crash.
std::vector<PluginClass> listPluginClasses(const std::string& path);

}  // namespace composer
