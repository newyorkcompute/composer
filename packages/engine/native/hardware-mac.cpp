#include "hardware-mac.h"

#include <stdexcept>
#include <vector>

namespace composer {

void check(OSStatus status, const char* step) {
  if (status != noErr) {
    throw std::runtime_error(std::string(step) + " failed: " + std::to_string(status));
  }
}

namespace {

std::string toText(CFStringRef text) {
  if (!text) return {};
  std::vector<char> letters(
      static_cast<size_t>(CFStringGetMaximumSizeForEncoding(CFStringGetLength(text), kCFStringEncodingUTF8)) + 1);
  const bool fits = CFStringGetCString(
      text, letters.data(), static_cast<CFIndex>(letters.size()), kCFStringEncodingUTF8);
  CFRelease(text);
  return fits ? letters.data() : std::string();
}

std::string textProperty(AudioDeviceID device, AudioObjectPropertySelector selector) {
  const AudioObjectPropertyAddress address{
      selector, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  CFStringRef text = nullptr;
  UInt32 size = sizeof(text);
  const auto status = AudioObjectGetPropertyData(device, &address, 0, nullptr, &size, &text);
  return status == noErr ? toText(text) : std::string();
}

/// What Chromium builds a device's label from: the name of what plays, such as the headphones in a
/// socket, or else that of the device.
std::string deviceName(AudioDeviceID device, Direction direction) {
  UInt32 source = deviceProperty<UInt32>(device, kAudioDevicePropertyDataSource, direction, 0);
  if (source) {
    CFStringRef name = nullptr;
    AudioValueTranslation translation{&source, sizeof(source), &name, sizeof(name)};
    UInt32 size = sizeof(translation);
    const AudioObjectPropertyAddress address{
        kAudioDevicePropertyDataSourceNameForIDCFString, static_cast<AudioObjectPropertyScope>(direction),
        kAudioObjectPropertyElementMain};
    const auto status = AudioObjectGetPropertyData(device, &address, 0, nullptr, &size, &translation);
    if (status == noErr && name) return toText(name);
  }
  return textProperty(device, kAudioObjectPropertyName);
}

/// Chromium adds how a device is connected, such as "MacBook Pro Speakers (Built-in)".
bool isLabelOf(const std::string& label, const std::string& name) {
  return !name.empty() && (label == name || label.rfind(name + " (", 0) == 0);
}

}  // namespace

AudioDeviceID findDevice(const std::string& label, Direction direction) {
  const AudioObjectPropertyAddress address{
      kAudioHardwarePropertyDevices, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  UInt32 size = 0;
  if (label.empty() ||
      AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &address, 0, nullptr, &size) != noErr) {
    return kAudioObjectUnknown;
  }
  std::vector<AudioDeviceID> devices(size / sizeof(AudioDeviceID));
  if (AudioObjectGetPropertyData(kAudioObjectSystemObject, &address, 0, nullptr, &size, devices.data()) != noErr) {
    return kAudioObjectUnknown;
  }
  devices.resize(size / sizeof(AudioDeviceID));
  AudioDeviceID found = kAudioObjectUnknown;
  size_t longest = 0;
  for (const auto device : devices) {
    // A microphone can have the same name as the speakers beside it.
    const auto stream =
        deviceProperty<AudioStreamID>(device, kAudioDevicePropertyStreams, direction, kAudioObjectUnknown);
    if (stream == kAudioObjectUnknown) continue;
    const auto name = deviceName(device, direction);
    if (name.size() <= longest || !isLabelOf(label, name)) continue;
    found = device;
    longest = name.size();
  }
  return found;
}

AudioDeviceID defaultDevice(Direction direction) {
  const AudioObjectPropertyAddress address{
      direction == Direction::IN ? kAudioHardwarePropertyDefaultInputDevice
                                 : kAudioHardwarePropertyDefaultOutputDevice,
      kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  AudioDeviceID device = kAudioObjectUnknown;
  UInt32 size = sizeof(device);
  const auto status = AudioObjectGetPropertyData(kAudioObjectSystemObject, &address, 0, nullptr, &size, &device);
  return status == noErr ? device : kAudioObjectUnknown;
}

bool isPartOfMac(AudioDeviceID device, Direction direction) {
  const bool isInput = direction == Direction::IN;
  // Where speakers and headphones share a device, only its source tells them apart.
  const auto source = deviceProperty<UInt32>(device, kAudioDevicePropertyDataSource, direction, 0);
  if (source) return source == (isInput ? 'imic' : 'ispk');
  return textProperty(device, kAudioDevicePropertyDeviceUID) ==
         (isInput ? "BuiltInMicrophoneDevice" : "BuiltInSpeakerDevice");
}

AudioUnit newOutputUnit(OSType kind) {
  AudioComponentDescription description{};
  description.componentType = kAudioUnitType_Output;
  description.componentSubType = kind;
  description.componentManufacturer = kAudioUnitManufacturer_Apple;
  AudioComponent component = AudioComponentFindNext(nullptr, &description);
  if (!component) throw std::runtime_error("no audio device");
  AudioUnit unit = nullptr;
  check(AudioComponentInstanceNew(component, &unit), "opening the audio device");
  return unit;
}

AudioStreamBasicDescription floatFormat(double sampleRate, UInt32 sides) {
  AudioStreamBasicDescription format{};
  format.mSampleRate = sampleRate;
  format.mFormatID = kAudioFormatLinearPCM;
  format.mFormatFlags = static_cast<UInt32>(kAudioFormatFlagsNativeFloatPacked) |
                        static_cast<UInt32>(kAudioFormatFlagIsNonInterleaved);
  format.mChannelsPerFrame = sides;
  format.mBitsPerChannel = 32;
  format.mFramesPerPacket = 1;
  format.mBytesPerFrame = sizeof(float);
  format.mBytesPerPacket = sizeof(float);
  return format;
}

void setBufferFrames(AudioUnit unit, UInt32 frames) {
  AudioUnitSetProperty(
      unit, kAudioDevicePropertyBufferFrameSize, kAudioUnitScope_Global, 0, &frames, sizeof(frames));
}

}  // namespace composer
