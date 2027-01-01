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
    case RECIPE: return createRecipe(device, sampleRate, framesPerBeat);
    case PLUGIN: return nullptr;
    default: return createEffect(device, sampleRate);
  }
}

const float* later(const float* side, int frames) { return side ? side + frames : nullptr; }
}  // namespace

void DeviceRack::Running::set(const Place& place) {
  float values[MAX_DEVICE_SETTINGS];
  for (int index = 0; index < MAX_DEVICE_SETTINGS; index += 1) values[index] = device.settings[index].at(place);
  sound->set(values);
}

void DeviceRack::Running::process(
    float* left, float* right, int frames, const Sidechain& sidechain, const Place& place) {
  const auto& settings = device.settings;
  const bool moves = std::any_of(std::begin(settings), std::end(settings), [&](const Setting& setting) {
    return setting.movesIn(place, frames);
  });
  if (!moves) {
    if (hasMoved) set(place);
    hasMoved = false;
    sound->goTo(place);
    sound->process(left, right, frames, sidechain);
    return;
  }
  hasMoved = true;
  const int step = sound->framesPerSet();
  for (int done = 0; done < frames; done += step) {
    const Place next = place.after(done);
    set(next);
    sound->goTo(next);
    const Sidechain rest = {later(sidechain[0], done), later(sidechain[1], done)};
    sound->process(left + done, right + done, std::min(step, frames - done), rest);
  }
}

void DeviceRack::addRow(const Devices& devices) {
  auto row = std::make_shared<Row>();
  for (const auto& device : devices) {
    row->push_back(std::make_unique<Running>(device, createSound(device, sampleRate_, framesPerBeat_)));
    if (device.sidechain >= 0 && (device.type != PLUGIN || device.plugin)) {
      const std::vector<float> silence(MAX_BLOCK_FRAMES);
      row->back()->listening = std::make_unique<Listening>(Listening{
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
    if (running->listening && found->second->listening) {
      running->listening->trackWait.continueFrom(found->second->listening->trackWait);
      running->listening->soundWait.continueFrom(found->second->listening->soundWait);
    }
    if (!running->sound) continue;
    running->sound->continueFrom(*found->second->sound);
  }
}

void DeviceRack::process(size_t row, float* left, float* right, const Parts& parts, const Timeline& timeline) {
  for (const auto& running : *rows_[row]) {
    const auto& device = running->device;
    const float* sides[2] = {nullptr, nullptr};
    if (running->listening) {
      auto& [trackWait, soundWait, heard] = *running->listening;
      for (int side = 0; side < 2; side += 1) {
        std::copy_n(timeline.soundOf(device.sidechain, side), parts.frames(), heard[side].begin());
        sides[side] = heard[side].data();
      }
      trackWait.process(heard[0].data(), heard[1].data(), parts.frames());
      soundWait.process(left, right, parts.frames());
    }
    if (running->sound) {
      for (const auto& [offset, frames, place, movesTo] : parts) {
        if (movesTo) running->sound->moveTo(*movesTo);
        running->process(
            left + offset, right + offset, frames, {later(sides[0], offset), later(sides[1], offset)}, place);
      }
      if (device.spectrum) device.spectrum->record(parts.clock, left, right, parts.frames());
    } else if (device.plugin) {
      const auto places = timeline.partsAt(parts.clock - device.lateFrames, parts.frames());
      device.plugin->process(
          version_, parts.clock, left, right, sides, device.knobs, places, {framesPerBeat_, sampleRate_});
    }
  }
}

}  // namespace composer
