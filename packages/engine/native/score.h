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
};

/// A stretch of audio on a track. Times are frames from the start of the song.
struct Region {
  int track;
  AudioRef audio;
  double start;
  double length;
  /// Where in the audio the region starts.
  double offset;
  bool isReversed;
  float initialGain;
  /// Straight lines from `initialGain` at the start through each point.
  std::vector<EnvelopePoint> points;
};

struct Note {
  double start;
  double end;
  int pitch;
  float velocity;
};

struct Track {
  /// Zero when muted.
  float gain;
  /// From -1, left, to 1, right.
  float pan;
  /// The group it plays through, or -1.
  int group;
  /// Plays the notes. Null on a track without any.
  std::shared_ptr<Instrument> instrument;
  std::vector<Note> notes;
  /// Before the gain and the pan.
  Devices devices;
  /// Frames to wait after them, for channels whose devices look ahead.
  size_t holdBack;
};

struct Group {
  /// Zero when muted.
  float gain;
  /// Before the gain.
  Devices devices;
  /// As on a track.
  size_t holdBack;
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
  float masterGain = 1;
  bool isMetronomeOn = false;
  AudioRef pulseSound;
  AudioRef accentSound;
  /// For the whole mix, before its gain. The clicks go around them.
  Devices masterDevices;
  /// How many frames late devices make the whole mix. The clicks wait as long.
  size_t latency = 0;
  std::vector<Group> groups;
  std::vector<Track> tracks;
  std::vector<Click> clicks;
  std::vector<Region> regions;
};

}  // namespace composer
