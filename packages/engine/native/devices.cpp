#include "devices.h"

#include <algorithm>

#include "plugin-effect.h"

namespace composer {

namespace {
std::unique_ptr<DeviceSound> createSound(const Device& device, double sampleRate, double framesPerBeat) {
  switch (device.type) {
    case EQ: return createEq(sampleRate);
    case FILTER: return createFilter(sampleRate);
    case DELAY: return createDelay(device, sampleRate, framesPerBeat);
    case COMPRESSOR: return createCompressor(sampleRate);
    case REVERB: return createReverb(device, sampleRate);
    case PLUGIN: return nullptr;
    default: return createEffect(device, sampleRate);
  }
}
}  // namespace

void DeviceRack::Running::set(const Place& place) {
  float values[MAX_DEVICE_SETTINGS];
  for (int index = 0; index < MAX_DEVICE_SETTINGS; index += 1) values[index] = device.settings[index].at(place);
  sound->set(values);
}

void DeviceRack::Running::process(float* left, float* right, int frames, const Place& place) {
  const auto& settings = device.settings;
  const bool moves = std::any_of(std::begin(settings), std::end(settings), [&](const Setting& setting) {
    return setting.movesIn(place, frames);
  });
  if (!moves) {
    if (hasMoved) set(place);
    hasMoved = false;
    sound->process(left, right, frames);
    return;
  }
  hasMoved = true;
  const int step = sound->framesPerSet();
  for (int done = 0; done < frames; done += step) {
    set(place.after(done));
    sound->process(left + done, right + done, std::min(step, frames - done));
  }
}

void DeviceRack::addRow(const Devices& devices) {
  auto& row = rows_.emplace_back();
  for (const auto& device : devices) {
    row.push_back(std::make_unique<Running>(device, createSound(device, sampleRate_, framesPerBeat_)));
    known_[device.id] = row.back().get();
  }
}

void DeviceRack::continueFrom(const DeviceRack& other) {
  for (const auto& [id, running] : known_) {
    const auto found = other.known_.find(id);
    if (found == other.known_.end() || found->second->device.type != running->device.type) continue;
    if (!running->sound) continue;
    running->sound->continueFrom(*found->second->sound);
  }
}

void DeviceRack::process(size_t row, float* left, float* right, const Parts& parts, const Timeline& timeline) {
  for (const auto& running : rows_[row]) {
    if (running->sound) {
      for (const auto& [offset, frames, place, movesTo] : parts) {
        if (movesTo) running->sound->moveTo(*movesTo);
        running->process(left + offset, right + offset, frames, place);
      }
    } else if (const auto& [id, type, settings, plugin, lateFrames] = running->device; plugin) {
      const auto heard = timeline.partsAt(parts.clock - lateFrames, parts.frames());
      plugin->process(version_, parts.clock, left, right, heard, {framesPerBeat_, sampleRate_});
    }
  }
}

}  // namespace composer
