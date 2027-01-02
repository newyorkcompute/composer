#pragma once

#include <memory>
#include <optional>
#include <vector>

#include "devices.h"
#include "instrument.h"

namespace composer {

/// Decoded audio, already stretched, pitched or reversed by the app.
struct Audio {
  /// One or two sides, equally long.
  std::vector<std::vector<float>> sides;
  /// Set once a score uses it. From then on the audio thread may read it, so it never changes.
  bool isInUse = false;

  long long frames() const { return static_cast<long long>(sides.front().size()); }
};

using AudioRef = std::shared_ptr<const Audio>;

struct EnvelopePoint {
  /// Frames after the region starts.
  double at;
  float gain;

  bool operator==(const EnvelopePoint&) const = default;
};

/// A stretch of audio on a track. Times are frames from the start of the song.
struct Region {
  AudioRef audio;
  double start;
  double length;
  /// Where in the audio the region starts.
  double offset;
  bool isReversed;
  float initialGain;
  /// Straight lines from `initialGain` at the start through each point.
  std::vector<EnvelopePoint> points;

  bool operator==(const Region&) const = default;
};

struct Note {
  double start;
  double end;
  int pitch;
  float velocity;
};

/// What a track or a group plays into a shared effect, on top of its own sound.
struct Send {
  int effect;
  /// On top of the gain of the channel.
  float gain;
  /// Frames to wait, to be in time with the others that play into the effect.
  size_t holdBack;
};

struct Track {
  /// Zero when muted.
  Setting gain;
  /// From -1, left, to 1, right.
  Setting pan;
  /// The group it plays through, or -1.
  int group;
  /// Plays the notes. Null on a track without any.
  std::shared_ptr<Instrument> instrument;
  /// The ones of the instrument that the song moves, if it is a plugin.
  Knobs knobs;
  std::vector<Note> notes;
  std::vector<Region> regions;
  /// Before the gain and the pan.
  Devices devices;
  /// Frames to wait after them, for channels whose devices look ahead.
  size_t holdBack;
  std::vector<Send> sends;
  /// A plugin elsewhere listens to it, also while it is muted.
  bool isSidechain = false;
  /// A microphone is heard through it.
  bool hearsInput = false;

  /// Whether anything uses what its clips play.
  bool needsRegions() const { return isSidechain || gain.base != 0 || !gain.points.empty(); }
};

/// Where several channels come together: a group, or a shared effect.
struct Bus {
  /// Zero when muted.
  Setting gain;
  /// Before the gain.
  Devices devices;
  /// As on a track.
  size_t holdBack;
  /// Only from a group.
  std::vector<Send> sends;
};

struct Click {
  double at;
  bool isAccent;
};

struct Cycle {
  double start;
  double end;

  bool operator==(const Cycle&) const = default;
};

/// A version of the song. Never changes once the audio thread has it.
struct Score {
  unsigned revision = 0;
  double framesPerBeat = 1;
  double end = 0;
  std::optional<Cycle> cycle;
  Setting masterGain{1, {}};
  bool isMetronomeOn = false;
  AudioRef pulseSound;
  AudioRef accentSound;
  /// For the whole mix, before its gain. The clicks go around them.
  Devices masterDevices;
  /// How many frames late devices make the whole mix. The clicks wait as long.
  size_t latency = 0;
  std::vector<Bus> groups;
  std::vector<Bus> effects;
  std::vector<Track> tracks;
  /// A microphone is heard in the whole mix, and not through a track.
  bool hearsInput = false;
  /// The order to play them in, so that a plugin can listen to a track that comes before its own.
  std::vector<size_t> trackOrder;
  std::vector<Click> clicks;
};

}  // namespace composer
