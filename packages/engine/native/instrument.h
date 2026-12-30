#pragma once

#include <memory>
#include <vector>

#include "note-queue.h"
#include "note-source.h"

namespace composer {

/// What plays a track's notes, and what the audio thread knows about it. It outlasts the versions
/// of the song that use it, so an edit doesn't cut off its sound.
class Instrument {
 public:
  explicit Instrument(std::unique_ptr<NoteSource> source);

  /// Main thread: someone plays or lets go of a key, whether or not the song plays.
  void playByHand(bool isOn, int pitch, float velocity) { queue_.push({0, isOn, pitch, velocity}); }

  // Audio thread, `plan` and then `render` for every block.

  /// Something the song does in the next block. In any order.
  void plan(const NoteEvent& event);
  /// How many notes of a pitch it holds for the song.
  int held(int pitch) const { return held_[pitch]; }
  bool overlapsNotes() const { return source_->overlapsNotes(); }
  /// Let go of the keys that are held by hand.
  void endNotesByHand();
  void silence() { source_->silence(); }
  /// Makes the sound of one block, with what was planned for it. `knobs` are for a plugin.
  void render(const Parts& parts, const Knobs& knobs, bool isPlaying, double beat, double tempo);
  /// Whether `side` holds the block at `clock`.
  bool hasRendered(long long clock) const { return renderedClock_ == clock; }
  const float* side(int index) const { return sides_[index].data(); }

 private:
  /// Passes an event on to the source. `held` counts the notes of the ones who play it.
  void add(const NoteEvent& event, int (&held)[128]);
  void takeNotesByHand();

  std::unique_ptr<NoteSource> source_;
  std::vector<NoteEvent> planned_;
  /// What the source gets, in order.
  std::vector<NoteEvent> events_;
  int held_[128] = {};
  int heldByHand_[128] = {};
  NoteQueue queue_;
  long long renderedClock_ = -1;
  std::vector<float> sides_[2];
};

}  // namespace composer
