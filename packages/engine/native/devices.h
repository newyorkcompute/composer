#pragma once

#include <memory>
#include <unordered_map>
#include <vector>

#include "device-sound.h"

namespace composer {

/// The sound goes through them in this order.
using Devices = std::vector<Device>;

/// The devices of one version of the song at work. Each has memory, such as an echo that is still
/// to come. The next version starts with a copy of it, so that both can play while one fades into
/// the other.
class DeviceRack {
 public:
  DeviceRack(double sampleRate, double framesPerBeat)
      : sampleRate_(sampleRate), framesPerBeat_(framesPerBeat) {}

  /// Adds the devices of one track, group or mix. Rows count from zero.
  void addRow(const Devices& devices);

  // Audio thread.

  /// Sound the way `other` does now.
  void continueFrom(const DeviceRack& other);
  /// Puts the devices of a row that move by themselves where they are at this frame of the song.
  void moveTo(size_t row, double frame);
  void process(size_t row, float* left, float* right, int frames, const Place& place);

 private:
  struct Running {
    Device device;
    std::unique_ptr<DeviceSound> sound;
    /// The knobs may not be where they were last set.
    bool hasMoved = true;

    void set(const Place& place);
    void process(float* left, float* right, int frames, const Place& place);
  };

  double sampleRate_;
  double framesPerBeat_;
  std::vector<std::vector<std::unique_ptr<Running>>> rows_;
  /// By the id of the device.
  std::unordered_map<unsigned, Running*> known_;
};

}  // namespace composer
