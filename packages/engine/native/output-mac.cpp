#include <mach/mach_time.h>

#include <algorithm>
#include <atomic>
#include <stdexcept>
#include <string>

#include "hardware-mac.h"
#include "output.h"

namespace composer {

namespace {

double hostTicksToMs(double ticks) {
  static const mach_timebase_info_data_t base = [] {
    mach_timebase_info_data_t info;
    mach_timebase_info(&info);
    return info;
  }();
  return ticks * base.numer / base.denom / 1e6;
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
    const auto device = findDevice(name, Direction::OUT);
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
    const auto device = currentDevice();
    if (device == kAudioObjectUnknown) return;
    const auto rate = deviceProperty<Float64>(device, kAudioDevicePropertyNominalSampleRate, Direction::OUT, 0);
    if (rate <= 0) return;
    const auto stream =
        deviceProperty<AudioStreamID>(device, kAudioDevicePropertyStreams, Direction::OUT, kAudioObjectUnknown);
    const auto frames = deviceProperty<UInt32>(device, kAudioDevicePropertyLatency, Direction::OUT, 0) +
                        deviceProperty<UInt32>(stream, kAudioStreamPropertyLatency, Direction::OUT, 0);
    latencyMs_ = frames * 1000 / rate;
    if (!isHurried_) return;
    // A heavy song needs longer pieces, or the sound breaks up.
    if (busiest_.exchange(0) > MAX_BUSY_SHARE) bufferFrames_ = std::min(2 * bufferFrames_, USUAL_FRAMES);
    // Again, since the computer's own choice may be another device by now.
    setBufferFrames(unit_, bufferFrames_);
  }

  void hurry(bool isHurried) override {
    if (isHurried == isHurried_) return;
    isHurried_ = isHurried;
    bufferFrames_ = isHurried ? HURRIED_FRAMES : USUAL_FRAMES;
    busiest_ = 0;
    setBufferFrames(unit_, bufferFrames_);
  }

  bool isBuiltIn() override { return isPartOfMac(currentDevice(), Direction::OUT); }

 private:
  /// macOS's own choice, which plays songs without a break.
  static constexpr UInt32 USUAL_FRAMES = 512;
  static constexpr UInt32 HURRIED_FRAMES = 128;
  /// Of the time that a piece of sound lasts, how much may go into making it.
  static constexpr double MAX_BUSY_SHARE = 0.7;

  AudioDeviceID currentDevice() const {
    AudioDeviceID device = kAudioObjectUnknown;
    UInt32 size = sizeof(device);
    AudioUnitGetProperty(
        unit_, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &device, &size);
    return device;
  }

  void open(AudioDeviceID device) {
    const bool isDefault = device == kAudioObjectUnknown;
    unit_ = newOutputUnit(
        isDefault ? static_cast<OSType>(kAudioUnitSubType_DefaultOutput)
                  : static_cast<OSType>(kAudioUnitSubType_HALOutput));
    const auto format = floatFormat(sampleRate_, 2);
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
    const auto began = mach_absolute_time();
    const double untilOutputMs =
        time.mFlags & kAudioTimeStampHostTimeValid
            ? hostTicksToMs(static_cast<double>(time.mHostTime) - static_cast<double>(began))
            : 0;
    render_(left, right, frames, nowMs() + untilOutputMs + latencyMs_.load());
    const double tookMs = hostTicksToMs(static_cast<double>(mach_absolute_time() - began));
    const double share = tookMs * sampleRate_ / 1000 / frames;
    if (share > busiest_.load(std::memory_order_relaxed)) busiest_.store(share, std::memory_order_relaxed);
    if (!isMuted_) return;
    std::fill_n(left, frames, 0.f);
    std::fill_n(right, frames, 0.f);
  }

  AudioUnit unit_ = nullptr;
  /// The one that it plays through. Unknown for the computer's own choice.
  AudioDeviceID device_ = kAudioObjectUnknown;
  bool isRunning_ = false;
  bool isHurried_ = false;
  UInt32 bufferFrames_ = USUAL_FRAMES;
  /// The largest share of its time that a piece took since the last look.
  std::atomic<double> busiest_{0};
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
