#pragma once

#include <memory>
#include <optional>
#include <unordered_map>
#include <vector>

#include "device-sound.h"
#include "hold-back.h"

namespace composer {

/// The sound goes through them in this order.
using Devices = std::vector<Device>;

/// Part of a block that plays one stretch of the song.
struct Part {
  int offset, frames;
  Place place;
  /// Set where devices pick up their place in the song: as soon as playback is asked for, in
  /// time to get there by the first beat, and wherever a pass begins.
  std::optional<double> movesTo;
};

/// A block, split where passes begin. None begin so close together that there are more.
struct Parts {
  /// Of the block, in frames since the engine started.
  long long clock = 0;
  Part items[5];
  int count = 0;
  const Part* begin() const { return items; }
  const Part* end() const { return items + count; }
  int frames() const { return count == 0 ? 0 : items[count - 1].offset + items[count - 1].frames; }
};

/// What devices can ask the song that they are in.
class Timeline {
 public:
  /// The places in a block that starts at `clock`.
  virtual Parts partsAt(long long clock, int frames) const = 0;
  /// One side of a track in this block, for a plugin that listens to it.
  virtual const float* soundOf(int track, int side) const = 0;

 protected:
  ~Timeline() = default;
};

/// The devices of one version of the song at work. Each has memory, such as an echo that is still
/// to come. The next version starts with a copy of it, so that both can play while one fades into
/// the other. A plugin can't be copied, so both versions share it. They can also share a whole row
/// whose sound is the same in both.
class DeviceRack {
  struct Running;

 public:
  /// The devices of one track, group or mix.
  using Row = std::vector<std::unique_ptr<Running>>;

  DeviceRack(double sampleRate, double framesPerBeat)
      : sampleRate_(sampleRate), framesPerBeat_(framesPerBeat) {}

  /// Rows count from zero.
  void addRow(const Devices& devices);
  /// Adds one that another version of the song has too. Only one of them may run it in each block.
  void addRow(std::shared_ptr<Row> row);
  const std::shared_ptr<Row>& lastRow() const { return rows_.back(); }

  // Audio thread.

  /// Sound the way `other` does now.
  void continueFrom(const DeviceRack& other);
  /// Runs the sound of a block through a row.
  /// `parts` are the places in it, which `timeline` also has for sound that gets there late.
  void process(size_t row, float* left, float* right, const Parts& parts, const Timeline& timeline);

 private:
  /// Keeps the sound of another track in time with what reaches the plugin.
  struct Sidechain {
    HoldBack trackWait;
    HoldBack soundWait;
    std::vector<float> sides[2];
  };
  struct Running {
    Device device;
    /// Null for a plugin.
    std::unique_ptr<DeviceSound> sound;
    /// The knobs may not be where they were last set.
    bool hasMoved = true;
    /// Only for a plugin that listens to another track.
    std::unique_ptr<Sidechain> sidechain = nullptr;

    void set(const Place& place);
    void process(float* left, float* right, int frames, const Place& place);
  };

  /// Tells one version of the song from the next.
  const unsigned long long version_ = ++versions_;
  static inline unsigned long long versions_ = 0;
  double sampleRate_;
  double framesPerBeat_;
  std::vector<std::shared_ptr<Row>> rows_;
  /// By the id of the device.
  std::unordered_map<unsigned, Running*> known_;
};

}  // namespace composer
