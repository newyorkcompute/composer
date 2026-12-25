#pragma once

#include <memory>

namespace composer {

constexpr int MAX_DEVICE_SETTINGS = 10;

/// One of Composer's own devices, with its settings, in the order `commands.ts` sends them.
struct Device {
  /// The same in every version of the song, so that its sound carries over from one to the next.
  unsigned id;
  /// An effect of the effects package, or one of the types below.
  int type;
  float settings[MAX_DEVICE_SETTINGS];
};

/// The devices that are only in this engine come after the effects of the effects package.
constexpr int EQ = 9;
constexpr int FILTER = 10;
constexpr int DELAY = 11;
constexpr int COMPRESSOR = 12;
constexpr int REVERB = 13;
constexpr int DEVICE_TYPE_COUNT = 14;

/// What a device does to sound.
class DeviceSound {
 public:
  virtual ~DeviceSound() = default;

  // Audio thread.

  /// Sound the way `other` does now. It is the same device in another version of the song.
  virtual void continueFrom(const DeviceSound& other) = 0;
  /// Playback starts from this second of the song.
  virtual void moveTo(double /*seconds*/) {}
  virtual void process(float* left, float* right, int frames) = 0;
};

std::unique_ptr<DeviceSound> createEffect(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createEq(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createFilter(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createCompressor(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createReverb(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createDelay(const Device& device, double sampleRate, double framesPerBeat);

}  // namespace composer
