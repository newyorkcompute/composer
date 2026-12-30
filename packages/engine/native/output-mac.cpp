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

/// macOS's default output unit follows the device chosen in System Settings, and converts to its
/// sample rate.
class Speakers : public Output {
 public:
  Speakers(double sampleRate, bool isMuted, Render render)
      : isMuted_(isMuted), render_(std::move(render)) {
    AudioComponentDescription description{};
    description.componentType = kAudioUnitType_Output;
    description.componentSubType = kAudioUnitSubType_DefaultOutput;
    description.componentManufacturer = kAudioUnitManufacturer_Apple;
    AudioComponent component = AudioComponentFindNext(nullptr, &description);
    if (!component) throw std::runtime_error("no audio output");
    check(AudioComponentInstanceNew(component, &unit_), "opening the output");

    AudioStreamBasicDescription format{};
    format.mSampleRate = sampleRate;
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
      check(set(kAudioUnitProperty_StreamFormat, format), "setting the format");
      check(set(kAudioUnitProperty_SetRenderCallback, callback), "setting the callback");
      check(AudioUnitInitialize(unit_), "starting the output");
    } catch (...) {
      AudioComponentInstanceDispose(unit_);
      throw;
    }
  }

  ~Speakers() override {
    stop();
    AudioUnitUninitialize(unit_);
    AudioComponentInstanceDispose(unit_);
  }

  void start() override {
    refresh();
    check(AudioOutputUnitStart(unit_), "starting the output");
  }

  void stop() override { AudioOutputUnitStop(unit_); }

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
  const bool isMuted_;
  const Render render_;
  std::atomic<double> latencyMs_{0};
};

}  // namespace

std::unique_ptr<Output> openSpeakers(double sampleRate, bool isMuted, Render render) {
  return std::make_unique<Speakers>(sampleRate, isMuted, std::move(render));
}

}  // namespace composer
