#pragma once

#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "note-source.h"

namespace composer {

/// An instrument made by someone else. What it adds to a `NoteSource` belongs to the main thread.
class Plugin : public NoteSource {
 public:
  /// All its settings, in a form only the plugin understands.
  virtual std::vector<char> state() = 0;
  /// True once after its settings have changed and then come to rest.
  virtual bool takeChange() = 0;
  /// How many seconds its sound comes late, once after it loads or that changes. Often it is zero.
  virtual std::optional<double> takeLatency() = 0;

  /// Shows its own window, or brings it to the front.
  virtual void openWindow(const std::string& title) = 0;
};

/// Throws if there is no usable instrument at `path`. An empty state leaves it as it comes. Offline,
/// it may take as long as it needs for each block.
std::unique_ptr<Plugin> loadPlugin(
    const std::string& path, double sampleRate, bool isOffline, const std::vector<char>& state);

/// Whether there is a plugin at `path` that plays notes. Doesn't start it, but does run some of its
/// code, so ask in a process that may crash.
bool isInstrumentPlugin(const std::string& path);

}  // namespace composer
