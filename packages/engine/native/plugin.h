#pragma once

#include <memory>
#include <string>
#include <vector>

namespace composer {

struct NoteEvent {
  /// Frames into the block.
  int offset;
  bool isOn;
  int pitch;
  /// From 0 to 1.
  float velocity;
};

struct PluginBlock {
  const std::vector<NoteEvent>& events;
  int frames;
  bool isPlaying;
  /// Where the song is, for sounds that follow it.
  double beat;
  double tempo;
};

/// An instrument made by someone else. All but `process` belongs to the main thread.
class Plugin {
 public:
  virtual ~Plugin() = default;

  /// Fills both sides. Runs on the audio thread.
  virtual void process(const PluginBlock& block, float* left, float* right) = 0;

  /// All its settings, in a form only the plugin understands.
  virtual std::vector<char> state() = 0;
  /// True once after its settings have changed and then come to rest.
  virtual bool takeChange() = 0;

  /// Shows its own window, or brings it to the front.
  virtual void openWindow(const std::string& title) = 0;
};

/// Throws if there is no usable instrument at `path`. An empty state leaves it as it comes.
std::unique_ptr<Plugin> loadPlugin(
    const std::string& path, double sampleRate, const std::vector<char>& state);

/// Whether there is a plugin at `path` that plays notes. Doesn't start it, but does run some of its
/// code, so ask in a process that may crash.
bool isInstrumentPlugin(const std::string& path);

}  // namespace composer
