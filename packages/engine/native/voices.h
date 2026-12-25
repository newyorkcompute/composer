#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

#include "engine.h"
#include "note-source.h"

namespace composer {

/// Plays notes with one of its voices each, as NotePlayer in the app does. A `Voice` has
/// - `void render(float* samples, int frames)`, for its next frames,
/// - `bool hasEnded() const`, once it is silent for good,
/// - `float releaseSeconds`, the time constant with which it fades once the note ends, or zero if
///   it rings on as if nothing had happened.
template <typename Voice>
class Voices : public NoteSource {
 public:
  void process(const NoteBlock& block, float* left, float* right) override {
    int done = 0;
    for (const auto& event : block.events) {
      render(left + done, right + done, event.offset - done);
      done = event.offset;
      if (event.isOn) startNote(event.pitch, event.velocity);
      else endNote(event.pitch);
    }
    render(left + done, right + done, block.frames - done);
  }

  bool overlapsNotes() const override { return true; }

  void silence() override {
    for (auto& note : notes_) {
      if (note.state != State::FREE) cut(note);
    }
  }

 protected:
  explicit Voices(double sampleRate) : sampleRate_(sampleRate), notes_(2 * MAX_NOTES), samples_(MAX_BLOCK_FRAMES) {}

  /// Gets a voice ready for a note. False if there is nothing to play.
  virtual bool start(Voice& voice, int pitch, float velocity) = 0;

  double sampleRate_;

 private:
  /// Past this, the oldest note gives way.
  static constexpr int MAX_NOTES = 32;
  /// The time constant with which a note fades when it is cut instead of let go.
  static constexpr float CUT_SECONDS = 0.015f;
  /// A fade this many time constants long ends 60 dB down.
  static constexpr int FADE_TIME_CONSTANTS = 7;

  enum class State { FREE, HELD, RELEASED, CUT };
  struct PlayingNote {
    State state = State::FREE;
    int pitch = 0;
    /// Counts up with every note.
    unsigned long long order = 0;
    Voice voice;
    float level = 1;
    float levelPerFrame = 1;
    /// Of the fade.
    int framesLeft = 0;
  };

  /// The first of the notes that `counts`, or null.
  template <typename Counts>
  PlayingNote* oldest(const Counts& counts) {
    PlayingNote* found = nullptr;
    for (auto& note : notes_) {
      if (counts(note) && (!found || note.order < found->order)) found = &note;
    }
    return found;
  }

  void startNote(int pitch, float velocity) {
    const auto counts = [](const PlayingNote& note) {
      return note.state == State::HELD || note.state == State::RELEASED;
    };
    if (std::count_if(notes_.begin(), notes_.end(), counts) >= MAX_NOTES) cut(*oldest(counts));
    PlayingNote* note = oldest([](const PlayingNote& other) { return other.state == State::FREE; });
    if (!note) note = oldest([](const PlayingNote& other) { return other.state == State::CUT; });
    note->state = State::FREE;
    if (!start(note->voice, pitch, velocity)) return;
    note->state = State::HELD;
    note->pitch = pitch;
    note->order = ++order_;
    note->level = 1;
    note->levelPerFrame = 1;
  }

  void endNote(int pitch) {
    PlayingNote* note = oldest([pitch](const PlayingNote& other) {
      return other.state == State::HELD && other.pitch == pitch;
    });
    if (!note) return;
    note->state = State::RELEASED;
    if (note->voice.releaseSeconds > 0) fade(*note, note->voice.releaseSeconds);
  }

  void cut(PlayingNote& note) {
    if (note.state == State::CUT) return;
    note.state = State::CUT;
    fade(note, CUT_SECONDS);
  }

  void fade(PlayingNote& note, float timeConstant) {
    const double frames = timeConstant * sampleRate_;
    note.levelPerFrame = static_cast<float>(std::exp(-1 / frames));
    note.framesLeft = static_cast<int>(frames * FADE_TIME_CONSTANTS);
  }

  void render(float* left, float* right, int frames) {
    if (frames <= 0) return;
    for (auto& note : notes_) {
      if (note.state == State::FREE) continue;
      const bool fades = note.levelPerFrame < 1;
      const int count = fades ? std::min(frames, note.framesLeft) : frames;
      note.voice.render(samples_.data(), count);
      for (int frame = 0; frame < count; frame += 1) {
        const float sample = samples_[frame] * note.level;
        left[frame] += sample;
        right[frame] += sample;
        note.level *= note.levelPerFrame;
      }
      if (fades) note.framesLeft -= count;
      if (note.voice.hasEnded() || (fades && note.framesLeft == 0)) note.state = State::FREE;
    }
  }

  std::vector<PlayingNote> notes_;
  std::vector<float> samples_;
  unsigned long long order_ = 0;
};

}  // namespace composer
