#pragma once

#include <memory>
#include <vector>

#include "setting.h"

namespace composer {

class PluginEffect;
class Spectrum;

constexpr int MAX_DEVICE_SETTINGS = 10;

/// One of Composer's own devices, with its settings, in the order `commands.ts` sends them. Or
/// someone else's.
struct Device {
  /// The same in every version of the song, so that its sound carries over from one to the next.
  unsigned id;
  /// An effect of the effects package, or one of the types below.
  int type;
  Setting settings[MAX_DEVICE_SETTINGS];
  /// Only for the type RECIPE: what it is made of, as recipe.h of the effects package says.
  std::vector<float> program = {};
  /// Only for the type PLUGIN, which has no settings here. Null if it could not be loaded.
  std::shared_ptr<PluginEffect> plugin = nullptr;
  /// How many frames late the sound reaches a plugin, which has to know where in the song it is.
  long long lateFrames = 0;
  /// The track that a plugin or a ducker listens to besides, or -1.
  int sidechain = -1;
  /// How many frames that track is ahead of the sound that reaches the device. Below zero, it is
  /// behind, and the sound waits for it. `lateFrames` has that wait in it.
  long long sidechainAhead = 0;
  /// The ones of the plugin that the song moves.
  Knobs knobs = {};
  /// Only for an EQ, whose sound the app draws. The versions of the song share it.
  std::shared_ptr<Spectrum> spectrum = nullptr;

  bool operator==(const Device&) const = default;
};

/// The devices that are only in this engine come after the effects of the effects package.
constexpr int EQ = 12;
constexpr int FILTER = 13;
constexpr int DELAY = 14;
constexpr int COMPRESSOR = 15;
constexpr int REVERB = 16;
/// An effect that someone described in words.
constexpr int RECIPE = 17;
constexpr int PLUGIN = 18;
constexpr int DEVICE_TYPE_COUNT = 19;

/// Both sides of the track that a device listens to, or nulls.
using Sidechain = const float* const[2];

/// The browser works in blocks of this many frames, and looks at some settings once in each.
constexpr int BROWSER_BLOCK_FRAMES = 128;

/// What a device does to sound.
class DeviceSound {
 public:
  virtual ~DeviceSound() = default;

  // Audio thread.

  /// Sound the way `other` does now. It is the same device in another version of the song.
  virtual void continueFrom(const DeviceSound& other) = 0;
  /// Playback starts from this frame of the song.
  virtual void moveTo(double /*frame*/) {}
  /// The next sound to process is from here.
  virtual void goTo(const Place& /*place*/) {}
  /// Move the knobs. `settings` has a value for each.
  virtual void set(const float* settings) = 0;
  /// How many frames go by before `set` is called again, while knobs move. As often as the browser
  /// looks at them.
  virtual int framesPerSet() const { return 1; }
  virtual void process(float* left, float* right, int frames, const Sidechain& sidechain) = 0;
};

// The caller sets their knobs before anything else.
std::unique_ptr<DeviceSound> createEffect(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createEq(double sampleRate);
std::unique_ptr<DeviceSound> createFilter(double sampleRate);
std::unique_ptr<DeviceSound> createCompressor(double sampleRate);
/// The length of its tail can't move while it plays, and neither can the time of the delay.
std::unique_ptr<DeviceSound> createReverb(const Device& device, double sampleRate);
std::unique_ptr<DeviceSound> createDelay(const Device& device, double sampleRate, double framesPerBeat);
std::unique_ptr<DeviceSound> createRecipe(const Device& device, double sampleRate, double framesPerBeat);
/// Only such a program may be given to `createRecipe`.
bool isPlayableRecipe(const std::vector<float>& program, double sampleRate);

}  // namespace composer
