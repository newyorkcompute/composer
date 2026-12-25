#pragma once

#include <memory>
#include <string>
#include <vector>

#include "plugin.h"

namespace composer {

/// A plugin that plays a track's notes, with what the audio thread knows about it. It outlasts
/// the versions of the song that use it, so an edit doesn't cut off its sound.
class Instrument {
 public:
  explicit Instrument(std::unique_ptr<Plugin> plugin);

  // Audio thread, in this order for every block.

  /// Something to do in the next block. In any order.
  void plan(const NoteEvent& event);
  bool isHeld(int pitch) const { return held_[pitch]; }
  /// Makes the sound of one block, with what was planned for it.
  void render(long long clock, int frames, bool isPlaying, double beat, double tempo);
  /// Whether `side` holds the block at `clock`.
  bool hasRendered(long long clock) const { return renderedClock_ == clock; }
  const float* side(int index) const { return sides_[index].data(); }

  // Main thread.

  Plugin& plugin() { return *plugin_; }

 private:
  std::unique_ptr<Plugin> plugin_;
  std::vector<NoteEvent> planned_;
  /// What the plugin gets: in order, and every start of a pitch after the end of the last one.
  std::vector<NoteEvent> events_;
  bool held_[128] = {};
  long long renderedClock_ = -1;
  std::vector<float> sides_[2];
};

}  // namespace composer
