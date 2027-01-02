#include <algorithm>
#include <stdexcept>
#include <vector>

#include "hardware-mac.h"
#include "input.h"

namespace composer {

namespace {

/// Short, so that people hear themselves soon.
constexpr UInt32 BUFFER_FRAMES = 128;
/// More than a device hands over at once.
constexpr UInt32 MAX_FRAMES = 4096;
constexpr AudioUnitElement MICROPHONE_SIDE = 1;
constexpr AudioUnitElement SPEAKER_SIDE = 0;

class Microphone : public Input {
 public:
  Microphone(std::string name, LiveInput& to) : name_(std::move(name)), to_(to) { open(wanted()); }

  ~Microphone() override { close(); }

  void refresh() override {
    const auto device = wanted();
    // Another program can change the sample rate at any time.
    if (device == device_ && rateOf(device) == rate_) return;
    close();
    open(device);
  }

  bool isBuiltIn() override { return isPartOfMac(device_, Direction::IN); }

 private:
  AudioDeviceID wanted() const {
    return name_.empty() ? defaultDevice(Direction::IN) : findDevice(name_, Direction::IN);
  }

  static double rateOf(AudioDeviceID device) {
    return deviceProperty<Float64>(device, kAudioDevicePropertyNominalSampleRate, Direction::IN, 0);
  }

  void open(AudioDeviceID device) {
    if (device == kAudioObjectUnknown) throw std::runtime_error("no microphone");
    unit_ = newOutputUnit(kAudioUnitSubType_HALOutput);
    try {
      const UInt32 isOn = 1;
      const UInt32 isOff = 0;
      check(
          set(kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, MICROPHONE_SIDE, isOn),
          "turning the microphone on");
      check(set(kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, SPEAKER_SIDE, isOff), "leaving the output off");
      check(set(kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, device), "choosing the microphone");

      // It can't convert sample rates, so it keeps the device's own.
      AudioStreamBasicDescription own{};
      UInt32 size = sizeof(own);
      check(
          AudioUnitGetProperty(
              unit_, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, MICROPHONE_SIDE, &own, &size),
          "reading the microphone's format");
      if (own.mSampleRate <= 0 || own.mChannelsPerFrame == 0) throw std::runtime_error("no sound from the microphone");
      sides_ = std::min<UInt32>(2, own.mChannelsPerFrame);
      const auto format = floatFormat(own.mSampleRate, sides_);
      check(
          set(kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, MICROPHONE_SIDE, format), "setting the format");
      check(
          set(kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, MAX_FRAMES),
          "setting the largest piece");
      const AURenderCallbackStruct callback{&Microphone::onSound, this};
      check(
          set(kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 0, callback), "setting the callback");
      check(AudioUnitInitialize(unit_), "opening the microphone");
      setBufferFrames(unit_, BUFFER_FRAMES);
      to_.begin(own.mSampleRate);
      check(AudioOutputUnitStart(unit_), "starting the microphone");
      device_ = device;
      rate_ = rateOf(device);
    } catch (...) {
      close();
      throw;
    }
  }

  void close() {
    device_ = kAudioObjectUnknown;
    if (!unit_) return;
    AudioOutputUnitStop(unit_);
    AudioUnitUninitialize(unit_);
    AudioComponentInstanceDispose(unit_);
    unit_ = nullptr;
  }

  template <typename Value>
  OSStatus set(AudioUnitPropertyID property, AudioUnitScope scope, AudioUnitElement element, const Value& value) {
    return AudioUnitSetProperty(unit_, property, scope, element, &value, sizeof(value));
  }

  static OSStatus onSound(
      void* self, AudioUnitRenderActionFlags* flags, const AudioTimeStamp* time, UInt32 element, UInt32 frames,
      AudioBufferList*) {
    return static_cast<Microphone*>(self)->take(flags, *time, element, frames);
  }

  OSStatus take(AudioUnitRenderActionFlags* flags, const AudioTimeStamp& time, UInt32 element, UInt32 frames) {
    if (frames > MAX_FRAMES) return kAudioUnitErr_TooManyFramesToProcess;
    // A list has room for one buffer, and the rest follow it.
    struct {
      AudioBufferList list;
      AudioBuffer second;
    } sound;
    sound.list.mNumberBuffers = sides_;
    for (UInt32 side = 0; side < sides_; side += 1) {
      auto& buffer = side == 0 ? sound.list.mBuffers[0] : sound.second;
      buffer = {1, static_cast<UInt32>(frames * sizeof(float)), buffers_[side].data()};
    }
    const auto status = AudioUnitRender(unit_, flags, &time, element, frames, &sound.list);
    if (status == noErr) to_.write(buffers_[0].data(), buffers_[sides_ - 1].data(), static_cast<int>(frames));
    return status;
  }

  const std::string name_;
  LiveInput& to_;
  AudioUnit unit_ = nullptr;
  AudioDeviceID device_ = kAudioObjectUnknown;
  double rate_ = 0;
  UInt32 sides_ = 1;
  std::vector<float> buffers_[2] = {std::vector<float>(MAX_FRAMES), std::vector<float>(MAX_FRAMES)};
};

}  // namespace

std::unique_ptr<Input> openMicrophone(const std::string& name, LiveInput& to) {
  return std::make_unique<Microphone>(name, to);
}

}  // namespace composer
