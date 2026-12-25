#include "devices.h"

namespace composer {

namespace {
std::unique_ptr<DeviceSound> createSound(const Device& device, double sampleRate, double framesPerBeat) {
  switch (device.type) {
    case EQ: return createEq(device, sampleRate);
    case FILTER: return createFilter(device, sampleRate);
    case DELAY: return createDelay(device, sampleRate, framesPerBeat);
    case COMPRESSOR: return createCompressor(device, sampleRate);
    case REVERB: return createReverb(device, sampleRate);
    default: return createEffect(device, sampleRate);
  }
}
}  // namespace

void DeviceRack::addRow(const Devices& devices) {
  auto& row = rows_.emplace_back();
  for (const auto& device : devices) {
    row.push_back(createSound(device, sampleRate_, framesPerBeat_));
    known_[device.id] = {device.type, row.back().get()};
  }
}

void DeviceRack::continueFrom(const DeviceRack& other) {
  for (const auto& [id, device] : known_) {
    const auto found = other.known_.find(id);
    if (found == other.known_.end() || found->second.type != device.type) continue;
    device.sound->continueFrom(*found->second.sound);
  }
}

void DeviceRack::moveTo(size_t row, double frame) {
  for (const auto& sound : rows_[row]) sound->moveTo(frame / sampleRate_);
}

void DeviceRack::process(size_t row, float* left, float* right, int frames) {
  for (const auto& sound : rows_[row]) sound->process(left, right, frames);
}

}  // namespace composer
