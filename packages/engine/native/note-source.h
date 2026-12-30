#pragma once

#include <vector>

#include "parts.h"

namespace composer {

struct NoteEvent {
  /// Frames into the block.
  int offset;
  bool isOn;
  int pitch;
  /// From 0 to 1.
  float velocity;
};

struct NoteBlock {
  /// In order.
  const std::vector<NoteEvent>& events;
  int frames;
  bool isPlaying;
  /// Where the song is, for sounds that follow it.
  double beat;
  double tempo;
  /// Both sides of another track, for an effect that listens to it. Null for none.
  const float* sidechain[2] = {nullptr, nullptr};
  /// The ones of a plugin that the song moves, and where in the song the block is. Null for none.
  const Knobs* knobs = nullptr;
  const Parts* parts = nullptr;
};

/// Turns notes into sound. These run on the audio thread.
class NoteSource {
 public:
  virtual ~NoteSource() = default;

  /// Fills both sides, which are silent before.
  virtual void process(const NoteBlock& block, float* left, float* right) = 0;

  /// Whether notes of one pitch can sound together. If not, each one ends the one before.
  virtual bool overlapsNotes() const { return false; }

  /// Playback has stopped or jumped, so that what still rings has to go, if it can.
  virtual void silence() {}
};

}  // namespace composer
