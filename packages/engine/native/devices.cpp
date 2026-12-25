#include "devices.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <new>

namespace composer {

namespace {
/// As in the app's audio worklet, since settings glide to their new values over one block.
constexpr int DEVICE_BLOCK_FRAMES = 128;
constexpr std::align_val_t VOICE_ALIGNMENT{16};

/// The first setting of these is how often they move back and forth each second.
bool isMoving(int effect) {
  return effect == CHORUS || effect == FLANGER || effect == PHASER || effect == TREMOLO;
}
}  // namespace

void DeviceRack::FreeVoice::operator()(Voice* voice) const {
  ::operator delete(static_cast<void*>(voice), VOICE_ALIGNMENT);
}

void DeviceRack::addRow(const Devices& devices) {
  auto& row = rows_.emplace_back();
  for (const auto& device : devices) {
    void* memory = ::operator new(static_cast<size_t>(composer_voice_bytes()), VOICE_ALIGNMENT);
    auto* voice = static_cast<Voice*>(memory);
    composer_start(voice, device.effect, sampleRate_);
    voices_[device.id] = voice;
    row.push_back({device, std::unique_ptr<Voice, FreeVoice>(voice)});
  }
}

void DeviceRack::continueFrom(const DeviceRack& other) {
  const auto bytes = static_cast<size_t>(composer_voice_bytes());
  for (const auto& [id, voice] : voices_) {
    const auto known = other.voices_.find(id);
    if (known != other.voices_.end()) std::memcpy(static_cast<void*>(voice), known->second, bytes);
  }
}

void DeviceRack::moveTo(size_t row, double frame) {
  const double seconds = frame / sampleRate_;
  for (auto& [device, voice] : rows_[row]) {
    if (!isMoving(device.effect)) continue;
    composer_move_to(voice.get(), static_cast<float>(std::fmod(device.settings[0] * seconds, 1)));
  }
}

void DeviceRack::process(size_t row, float* left, float* right, int frames) {
  if (rows_[row].empty()) return;
  alignas(16) float block[2 * DEVICE_BLOCK_FRAMES];
  for (int done = 0; done < frames; done += DEVICE_BLOCK_FRAMES) {
    const int count = std::min(DEVICE_BLOCK_FRAMES, frames - done);
    std::copy_n(left + done, count, block);
    std::copy_n(right + done, count, block + count);
    for (auto& [device, voice] : rows_[row]) {
      composer_process(voice.get(), device.settings, block, block, count);
    }
    std::copy_n(block, count, left + done);
    std::copy_n(block + count, count, right + done);
  }
}

}  // namespace composer
