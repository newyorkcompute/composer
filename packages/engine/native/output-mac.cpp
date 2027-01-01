#include <AudioToolbox/AudioToolbox.h>
#include <CoreAudio/CoreAudio.h>
#include <mach/mach_time.h>

#include <algorithm>
#include <atomic>
#include <stdexcept>
#include <string>
#include <vector>

#include "output.h"

namespace composer {

namespace {

void check(OSStatus status, const char* step) {
  if (status != noErr) {
    throw std::runtime_error(std::string(step) + " failed: " + std::to_string(status));
  }
}

double hostTicksToMs(double ticks) {
  static const mach_timebase_info_data_t base = [] {
    mach_timebase_info_data_t info;
    mach_timebase_info(&info);
    return info;
  }();
  return ticks * base.numer / base.denom / 1e6;
}

/// Of a list, the first one.
template <typename Value>
Value outputProperty(AudioObjectID object, AudioObjectPropertySelector selector, Value fallback) {
  const AudioObjectPropertyAddress address{
      selector, kAudioObjectPropertyScopeOutput, kAudioObjectPropertyElementMain};
  Value value = fallback;
  UInt32 size = sizeof(value);
  const auto status = AudioObjectGetPropertyData(object, &address, 0, nullptr, &size, &value);
  return status == noErr && size > 0 ? value : fallback;
}

std::string toText(CFStringRef text) {
  if (!text) return {};
  std::vector<char> letters(
      static_cast<size_t>(CFStringGetMaximumSizeForEncoding(CFStringGetLength(text), kCFStringEncodingUTF8)) + 1);
  const bool fits = CFStringGetCString(
      text, letters.data(), static_cast<CFIndex>(letters.size()), kCFStringEncodingUTF8);
  CFRelease(text);
  return fits ? letters.data() : std::string();
}

/// What Chromium builds a device's label from: the name of what plays, such as the headphones in a
/// socket, or else that of the device.
std::string outputName(AudioDeviceID device) {
  UInt32 source = outputProperty<UInt32>(device, kAudioDevicePropertyDataSource, 0);
  if (source) {
    CFStringRef name = nullptr;
    AudioValueTranslation translation{&source, sizeof(source), &name, sizeof(name)};
    UInt32 size = sizeof(translation);
    const AudioObjectPropertyAddress address{
        kAudioDevicePropertyDataSourceNameForIDCFString, kAudioObjectPropertyScopeOutput,
        kAudioObjectPropertyElementMain};
    const auto status = AudioObjectGetPropertyData(device, &address, 0, nullptr, &size, &translation);
    if (status == noErr && name) return toText(name);
  }
  const AudioObjectPropertyAddress address{
      kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
  CFStringRef name = nullptr;
  UInt32 size = sizeof(name);
  const auto status = AudioObjectGetPropertyData(device, &address, 0, nullptr, &size, &name);
  return status == noErr ? toText(name) : std::string();
}

/// Chromium adds how a device is connected, such as "MacBook Pro Speakers (Built-in)".
bool isLabelOf(const std::string& label, const std::string& name) {
  return !name.empty() && (label == name || label.rfind(name + " (", 0) == 0);
}

/// `kAudioObjectUnknown` if no output is called that.
AudioDeviceID findOutput(const std::string& label) {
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
    if (outputProperty<AudioStreamID>(device, kAudioDevicePropertyStreams, kAudioObjectUnknown) == kAudioObjectUnknown) {
      continue;
    }
    const auto name = outputName(device);
    if (name.size() <= longest || !isLabelOf(label, name)) continue;
    found = device;
    longest = name.size();
  }
  return found;
}

/// macOS's default output unit follows the device chosen in System Settings. Another unit plays
/// through a given one. Both convert to the device's sample rate.
class Speakers : public Output {
 public:
  Speakers(double sampleRate, bool isMuted, Render render)
      : sampleRate_(sampleRate), isMuted_(isMuted), render_(std::move(render)) {
    open(kAudioObjectUnknown);
  }

  ~Speakers() override { close(); }

  void start() override {
    refresh();
    check(AudioOutputUnitStart(unit_), "starting the output");
    isRunning_ = true;
  }

  void stop() override {
    AudioOutputUnitStop(unit_);
    isRunning_ = false;
  }

  void choose(const std::string& name) override {
    const auto device = findOutput(name);
    if (device == device_) return;
    close();
    try {
      reopen(device);
      device_ = device;
    } catch (const std::runtime_error&) {
      // Another program may have it to itself.
      if (device == kAudioObjectUnknown) throw;
      close();
      reopen(kAudioObjectUnknown);
      device_ = kAudioObjectUnknown;
    }
  }

  /// What the device and its stream add after a buffer's own time stamp, which Bluetooth can make
  /// long. The time stamp counts the buffer and the device's safety offset. As in Chromium, so that
  /// both engines place a recording alike.
  void refresh() override {
    AudioDeviceID device = kAudioObjectUnknown;
    UInt32 size = sizeof(device);
    AudioUnitGetProperty(
        unit_, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, &size);
    if (device == kAudioObjectUnknown) return;
    const auto rate = outputProperty<Float64>(device, kAudioDevicePropertyNominalSampleRate, 0);
    if (rate <= 0) return;
    const auto stream =
        outputProperty<AudioStreamID>(device, kAudioDevicePropertyStreams, kAudioObjectUnknown);
    const auto frames = outputProperty<UInt32>(device, kAudioDevicePropertyLatency, 0) +
                        outputProperty<UInt32>(stream, kAudioStreamPropertyLatency, 0);
    latencyMs_ = frames * 1000 / rate;
  }

 private:
  void open(AudioDeviceID device) {
    const bool isDefault = device == kAudioObjectUnknown;
    AudioComponentDescription description{};
    description.componentType = kAudioUnitType_Output;
    description.componentSubType = isDefault ? static_cast<OSType>(kAudioUnitSubType_DefaultOutput)
                                             : static_cast<OSType>(kAudioUnitSubType_HALOutput);
    description.componentManufacturer = kAudioUnitManufacturer_Apple;
    AudioComponent component = AudioComponentFindNext(nullptr, &description);
    if (!component) throw std::runtime_error("no audio output");
    check(AudioComponentInstanceNew(component, &unit_), "opening the output");

    AudioStreamBasicDescription format{};
    format.mSampleRate = sampleRate_;
    format.mFormatID = kAudioFormatLinearPCM;
    format.mFormatFlags = static_cast<UInt32>(kAudioFormatFlagsNativeFloatPacked) |
                          static_cast<UInt32>(kAudioFormatFlagIsNonInterleaved);
    format.mChannelsPerFrame = 2;
    format.mBitsPerChannel = 32;
    format.mFramesPerPacket = 1;
    format.mBytesPerFrame = sizeof(float);
    format.mBytesPerPacket = sizeof(float);
    AURenderCallbackStruct callback{&Speakers::onRender, this};
    try {
      if (!isDefault) {
        check(
            AudioUnitSetProperty(
                unit_, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, sizeof(device)),
            "choosing the output");
      }
      check(set(kAudioUnitProperty_StreamFormat, format), "setting the format");
      check(set(kAudioUnitProperty_SetRenderCallback, callback), "setting the callback");
      check(AudioUnitInitialize(unit_), "starting the output");
    } catch (...) {
      close();
      throw;
    }
  }

  void close() {
    if (!unit_) return;
    AudioOutputUnitStop(unit_);
    AudioUnitUninitialize(unit_);
    AudioComponentInstanceDispose(unit_);
    unit_ = nullptr;
  }

  /// Goes on playing if it did before.
  void reopen(AudioDeviceID device) {
    open(device);
    refresh();
    if (isRunning_) check(AudioOutputUnitStart(unit_), "starting the output");
  }

  template <typename Value>
  OSStatus set(AudioUnitPropertyID property, const Value& value) {
    return AudioUnitSetProperty(unit_, property, kAudioUnitScope_Input, 0, &value, sizeof(value));
  }

  static OSStatus onRender(
      void* self, AudioUnitRenderActionFlags*, const AudioTimeStamp* time, UInt32, UInt32 frames,
      AudioBufferList* buffers) {
    static_cast<Speakers*>(self)->fill(*time, static_cast<int>(frames), *buffers);
    return noErr;
  }

  void fill(const AudioTimeStamp& time, int frames, AudioBufferList& buffers) {
    auto* left = static_cast<float*>(buffers.mBuffers[0].mData);
    auto* right = static_cast<float*>(buffers.mBuffers[1].mData);
    const double untilOutputMs =
        time.mFlags & kAudioTimeStampHostTimeValid
            ? hostTicksToMs(static_cast<double>(time.mHostTime) - static_cast<double>(mach_absolute_time()))
            : 0;
    render_(left, right, frames, nowMs() + untilOutputMs + latencyMs_.load());
    if (!isMuted_) return;
    std::fill_n(left, frames, 0.f);
    std::fill_n(right, frames, 0.f);
  }

  AudioUnit unit_ = nullptr;
  /// The one that it plays through. Unknown for the computer's own choice.
  AudioDeviceID device_ = kAudioObjectUnknown;
  bool isRunning_ = false;
  const double sampleRate_;
  const bool isMuted_;
  const Render render_;
  std::atomic<double> latencyMs_{0};
};

}  // namespace

std::unique_ptr<Output> openSpeakers(double sampleRate, bool isMuted, Render render) {
  return std::make_unique<Speakers>(sampleRate, isMuted, std::move(render));
}

}  // namespace composer
