#pragma once

#include <memory>
#include <vector>

#include "devices.h"
#include "plugin.h"

namespace composer {

/// A plugin that works on the sound of a channel, and what the audio thread knows about it.
///
/// While one version of the song fades into the next, both need it, but it can only play once. So
/// it listens to the first of them to ask in each block, and the other gets the same sound.
class PluginEffect {
 public:
  explicit PluginEffect(std::unique_ptr<Plugin> plugin);

  struct Timing {
    double framesPerBeat;
    double sampleRate;
  };

  /// Audio thread. `version` tells which version of the song asks, and `clock` which block it is.
  /// `sidechain` has both sides of the track that it listens to besides, or nulls. `parts` are the
  /// places in the song that the sound is from, and `knobs` move with them.
  void process(
      unsigned long long version, long long clock, float* left, float* right,
      const float* const (&sidechain)[2], const Knobs& knobs, const Parts& parts,
      const Timing& timing);

 private:
  std::unique_ptr<Plugin> plugin_;
  const std::vector<NoteEvent> noNotes_;
  long long clock_ = -1;
  /// The one it listens to, and the one that got the same sound.
  unsigned long long version_ = 0;
  unsigned long long otherVersion_ = 0;
  struct Side {
    /// The sound of the block at `clock_`.
    std::vector<float> sound;
    /// The last sample it was given in there.
    float lastInput = 0;
    /// From the last sample the other version would have given it, to `lastInput`.
    float gap = 0;
    /// The gap when it began to listen to another version. It closes slowly, so nothing clicks.
    float closingGap = 0;
  };
  Side sides_[2];
  /// Since it began to listen to another version.
  int closedFrames_ = 0;
};

}  // namespace composer
