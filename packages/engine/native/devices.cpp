#include "devices.h"

#include <algorithm>

#include "engine.h"
#include "plugin-effect.h"
#include "spectrum.h"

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
  auto row = std::make_shared<Row>();
  for (const auto& device : devices) {
    row->push_back(std::make_unique<Running>(device, createSound(device, sampleRate_, framesPerBeat_)));
    if (device.plugin && device.sidechain >= 0) {
      const std::vector<float> silence(MAX_BLOCK_FRAMES);
      row->back()->sidechain = std::make_unique<Sidechain>(Sidechain{
          HoldBack(static_cast<size_t>(std::max(0LL, device.sidechainAhead))),
          HoldBack(static_cast<size_t>(std::max(0LL, -device.sidechainAhead))),
          {silence, silence},
      });
    }
  }
  addRow(std::move(row));
}

void DeviceRack::addRow(std::shared_ptr<Row> row) {
  for (const auto& running : *row) known_[running->device.id] = running.get();
  rows_.push_back(std::move(row));
}

void DeviceRack::continueFrom(const DeviceRack& other) {
  for (const auto& [id, running] : known_) {
    const auto found = other.known_.find(id);
    if (found == other.known_.end() || found->second->device.type != running->device.type) continue;
    if (found->second == running) continue;
    if (running->sidechain && found->second->sidechain) {
      running->sidechain->trackWait.continueFrom(found->second->sidechain->trackWait);
      running->sidechain->soundWait.continueFrom(found->second->sidechain->soundWait);
    }
    if (!running->sound) continue;
    running->sound->continueFrom(*found->second->sound);
  }
}

void DeviceRack::process(size_t row, float* left, float* right, const Parts& parts, const Timeline& timeline) {
  for (const auto& running : *rows_[row]) {
    if (running->sound) {
      for (const auto& [offset, frames, place, movesTo] : parts) {
        if (movesTo) running->sound->moveTo(*movesTo);
        running->process(left + offset, right + offset, frames, place);
      }
      const auto& spectrum = running->device.spectrum;
      if (spectrum) spectrum->record(parts.clock, left, right, parts.frames());
    } else if (const auto& device = running->device; device.plugin) {
      const float* sides[2] = {nullptr, nullptr};
      if (running->sidechain) {
        auto& [trackWait, soundWait, heard] = *running->sidechain;
        for (int side = 0; side < 2; side += 1) {
          std::copy_n(timeline.soundOf(device.sidechain, side), parts.frames(), heard[side].begin());
          sides[side] = heard[side].data();
        }
        trackWait.process(heard[0].data(), heard[1].data(), parts.frames());
        soundWait.process(left, right, parts.frames());
      }
      const auto places = timeline.partsAt(parts.clock - device.lateFrames, parts.frames());
      device.plugin->process(
          version_, parts.clock, left, right, sides, device.knobs, places, {framesPerBeat_, sampleRate_});
    }
  }
}

}  // namespace composer
