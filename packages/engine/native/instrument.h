#pragma once

#include <memory>
#include <vector>

#include "note-source.h"

namespace composer {

/// What plays a track's notes, and what the audio thread knows about it. It outlasts the versions
/// of the song that use it, so an edit doesn't cut off its sound.
class Instrument {
 public:
  explicit Instrument(std::unique_ptr<NoteSource> source);

  // Audio thread, `plan` and then `render` for every block.

  /// Something to do in the next block. In any order.
  void plan(const NoteEvent& event);
  /// How many notes of a pitch it holds.
  int held(int pitch) const { return held_[pitch]; }
  bool overlapsNotes() const { return source_->overlapsNotes(); }
  void silence() { source_->silence(); }
  /// Makes the sound of one block, with what was planned for it.
  void render(long long clock, int frames, bool isPlaying, double beat, double tempo);
  /// Whether `side` holds the block at `clock`.
  bool hasRendered(long long clock) const { return renderedClock_ == clock; }
  const float* side(int index) const { return sides_[index].data(); }

 private:
  std::unique_ptr<NoteSource> source_;
  std::vector<NoteEvent> planned_;
  /// What the source gets, in order.
  std::vector<NoteEvent> events_;
  int held_[128] = {};
  long long renderedClock_ = -1;
  std::vector<float> sides_[2];
};

}  // namespace composer
