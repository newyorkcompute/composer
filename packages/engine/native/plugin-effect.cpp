#include "plugin-effect.h"

#include <algorithm>
#include <utility>

#include "engine.h"

namespace composer {

PluginEffect::PluginEffect(std::unique_ptr<Plugin> plugin) : plugin_(std::move(plugin)) {
  for (auto& side : sides_) side.sound.resize(MAX_BLOCK_FRAMES);
}

void PluginEffect::process(
    unsigned long long version, float* left, float* right, const Parts& parts, const Timing& timing) {
  float* const sounds[2] = {left, right};
  const int frames = parts.frames();
  if (frames == 0) return;

  if (parts.clock == clock_) {
    otherVersion_ = version;
    for (int side = 0; side < 2; side += 1) {
      sides_[side].gap = sides_[side].lastInput - sounds[side][frames - 1];
      std::copy_n(sides_[side].sound.begin(), frames, sounds[side]);
    }
    return;
  }

  const int fadeFrames = static_cast<int>(CHANGE_FADE_SECONDS * timing.sampleRate);
  if (version != version_) {
    for (auto& side : sides_) side.closingGap = version == otherVersion_ ? side.gap : 0;
    closedFrames_ = 0;
    version_ = version;
  }
  clock_ = parts.clock;
  for (int side = 0; side < 2; side += 1) {
    auto& [sound, lastInput, gap, closingGap] = sides_[side];
    lastInput = sounds[side][frames - 1];
    for (int frame = 0; frame < std::min(frames, fadeFrames - closedFrames_); frame += 1) {
      sounds[side][frame] += closingGap * static_cast<float>(fadeFrames - closedFrames_ - frame) / fadeFrames;
    }
  }
  closedFrames_ = std::min(fadeFrames, closedFrames_ + frames);

  const double tempo = 60 * timing.sampleRate / timing.framesPerBeat;
  for (const auto& [offset, count, place, movesTo] : parts) {
    const double beat = (place.frame - timing.lateFrames) / timing.framesPerBeat;
    plugin_->process({noNotes_, count, place.isMoving, beat, tempo}, left + offset, right + offset);
  }
  for (int side = 0; side < 2; side += 1) std::copy_n(sounds[side], frames, sides_[side].sound.begin());
}

}  // namespace composer
