/// What the Mac's audio output and its microphone have in common.
#pragma once

#include <AudioToolbox/AudioToolbox.h>
#include <CoreAudio/CoreAudio.h>

#include <string>

namespace composer {

/// One side of a device. Many have both.
enum class Direction : AudioObjectPropertyScope {
  IN = kAudioObjectPropertyScopeInput,
  OUT = kAudioObjectPropertyScopeOutput,
};

/// Throws if `step` failed.
void check(OSStatus status, const char* step);

/// Of a list, the first one.
template <typename Value>
Value deviceProperty(
    AudioObjectID object, AudioObjectPropertySelector selector, Direction direction, Value fallback) {
  const AudioObjectPropertyAddress address{
      selector, static_cast<AudioObjectPropertyScope>(direction), kAudioObjectPropertyElementMain};
  Value value = fallback;
  UInt32 size = sizeof(value);
  const auto status = AudioObjectGetPropertyData(object, &address, 0, nullptr, &size, &value);
  return status == noErr && size > 0 ? value : fallback;
}

/// The one that Chromium calls `label`, or `kAudioObjectUnknown`.
AudioDeviceID findDevice(const std::string& label, Direction direction);

/// The one chosen in System Settings, or `kAudioObjectUnknown` if there is none.
AudioDeviceID defaultDevice(Direction direction);

/// Whether it is the Mac's own speakers or microphone, and not something in its headphone socket.
bool isPartOfMac(AudioDeviceID device, Direction direction);

/// A unit for input or output. Throws if there is no such thing.
AudioUnit newOutputUnit(OSType kind);

/// Samples as the engine has them, each side apart.
AudioStreamBasicDescription floatFormat(double sampleRate, UInt32 sides);

/// Asks a device to hand over sound in pieces of about this size. Other programs keep their own.
void setBufferFrames(AudioUnit unit, UInt32 frames);

}  // namespace composer
