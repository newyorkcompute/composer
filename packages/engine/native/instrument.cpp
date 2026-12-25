#include "instrument.h"

#include <algorithm>

#include "engine.h"

namespace composer {

namespace {
/// More than fit in one block of real music.
constexpr size_t MAX_PLANNED = 512;
}  // namespace

Instrument::Instrument(std::unique_ptr<Plugin> plugin) : plugin_(std::move(plugin)) {
  planned_.reserve(MAX_PLANNED);
  events_.reserve(2 * MAX_PLANNED);
  for (auto& side : sides_) side.resize(MAX_BLOCK_FRAMES);
}

void Instrument::plan(const NoteEvent& event) {
  if (planned_.size() < MAX_PLANNED) planned_.push_back(event);
}

void Instrument::render(long long clock, int frames, bool isPlaying, double beat, double tempo) {
  // Ends first, so that a repeated note isn't ended by the one before it.
  std::sort(planned_.begin(), planned_.end(), [](const NoteEvent& a, const NoteEvent& b) {
    return a.offset != b.offset ? a.offset < b.offset : a.isOn < b.isOn;
  });
  events_.clear();
  for (const auto& event : planned_) {
    if (held_[event.pitch]) events_.push_back({event.offset, false, event.pitch, 0});
    if (event.isOn) events_.push_back(event);
    held_[event.pitch] = event.isOn;
  }
  planned_.clear();

  for (auto& side : sides_) std::fill_n(side.begin(), frames, 0.f);
  plugin_->process({events_, frames, isPlaying, beat, tempo}, sides_[0].data(), sides_[1].data());
  renderedClock_ = clock;
}

}  // namespace composer
