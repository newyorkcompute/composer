#pragma once

#include <memory>
#include <unordered_map>
#include <vector>

#include "../../effects/src/effects.h"

namespace composer {

/// One of Composer's own effects, with its settings, in the order of its knobs.
struct Device {
  /// The same in every version of the song, so that its sound carries over from one to the next.
  unsigned id;
  int effect;
  float settings[MAX_SETTINGS];
};

/// The sound goes through them in this order.
using Devices = std::vector<Device>;

/// The devices of one version of the song at work. Each has memory, such as an echo that is still
/// to come. The next version starts with a copy of it, so that both can play while one fades into
/// the other.
class DeviceRack {
 public:
  explicit DeviceRack(float sampleRate) : sampleRate_(sampleRate) {}

  /// Adds the devices of one track, group or mix. Rows count from zero.
  void addRow(const Devices& devices);

  // Audio thread.

  /// Sound the way `other` does now.
  void continueFrom(const DeviceRack& other);
  /// Puts the devices of a row that move by themselves where they are at this frame of the song.
  void moveTo(size_t row, double frame);
  void process(size_t row, float* left, float* right, int frames);

 private:
  struct FreeVoice {
    void operator()(Voice* voice) const;
  };
  struct Slot {
    Device device;
    std::unique_ptr<Voice, FreeVoice> voice;
  };

  float sampleRate_;
  std::vector<std::vector<Slot>> rows_;
  /// By the id of the device.
  std::unordered_map<unsigned, Voice*> voices_;
};

}  // namespace composer
