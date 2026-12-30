#include "instrument.h"

#include <algorithm>

#include "engine.h"

namespace composer {

namespace {
/// More than fit in one block of real music.
constexpr size_t MAX_PLANNED = 512;
}  // namespace

Instrument::Instrument(std::unique_ptr<NoteSource> source) : source_(std::move(source)) {
  planned_.reserve(MAX_PLANNED);
  events_.reserve(4 * MAX_PLANNED);
  for (auto& side : sides_) side.resize(MAX_BLOCK_FRAMES);
}

void Instrument::plan(const NoteEvent& event) {
  if (planned_.size() < MAX_PLANNED) planned_.push_back(event);
}

void Instrument::add(const NoteEvent& event, int (&held)[128]) {
  const int pitch = event.pitch;
  const NoteEvent end{event.offset, false, pitch, 0};
  if (overlapsNotes()) {
    if (!event.isOn && held[pitch] == 0) return;
    events_.push_back(event.isOn ? event : end);
    held[pitch] += event.isOn ? 1 : -1;
    return;
  }
  // The song and a hand can both hold the one note, which lasts until the last of them lets go.
  const auto isHeld = [&] { return held_[pitch] + heldByHand_[pitch] > 0; };
  const bool wasHeld = isHeld();
  held[pitch] = event.isOn ? 1 : 0;
  if (wasHeld && (event.isOn || !isHeld())) events_.push_back(end);
  if (event.isOn) events_.push_back(event);
}

void Instrument::takeNotesByHand() {
  bool hasStarted[128] = {};
  while (const NoteEvent* event = queue_.front()) {
    // A key let go of within a block still sounds until the next one.
    if (!event->isOn && hasStarted[event->pitch]) return;
    hasStarted[event->pitch] = event->isOn;
    add(*event, heldByHand_);
    queue_.pop();
  }
}

void Instrument::endNotesByHand() {
  for (int pitch = 0; pitch < 128; pitch += 1) {
    while (heldByHand_[pitch] > 0) add({0, false, pitch, 0}, heldByHand_);
  }
}

void Instrument::render(
    const Parts& parts, const Knobs& knobs, bool isPlaying, double beat, double tempo) {
  const int frames = parts.frames();
  takeNotesByHand();
  // Ends first, so that a repeated note isn't ended by the one before it.
  std::sort(planned_.begin(), planned_.end(), [](const NoteEvent& a, const NoteEvent& b) {
    return a.offset != b.offset ? a.offset < b.offset : a.isOn < b.isOn;
  });
  for (const auto& event : planned_) add(event, held_);
  planned_.clear();

  for (auto& side : sides_) std::fill_n(side.begin(), frames, 0.f);
  NoteBlock block{events_, frames, isPlaying, beat, tempo};
  block.knobs = &knobs;
  block.parts = &parts;
  source_->process(block, sides_[0].data(), sides_[1].data());
  events_.clear();
  renderedClock_ = parts.clock;
}

}  // namespace composer
