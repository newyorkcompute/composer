#pragma once

#include <array>
#include <atomic>

#include "note-source.h"

namespace composer {

/// Hands notes from one thread to another without either waiting.
class NoteQueue {
 public:
  /// The first thread. A note is lost if the other one has not looked for a long time.
  void push(const NoteEvent& event) {
    const unsigned end = end_.load(std::memory_order_relaxed);
    if (end - start_.load(std::memory_order_acquire) == SIZE) return;
    events_[end % SIZE] = event;
    end_.store(end + 1, std::memory_order_release);
  }

  // The second thread.

  /// The oldest one, or null.
  const NoteEvent* front() const {
    const unsigned start = start_.load(std::memory_order_relaxed);
    return start == end_.load(std::memory_order_acquire) ? nullptr : &events_[start % SIZE];
  }
  void pop() { start_.fetch_add(1, std::memory_order_release); }

 private:
  static constexpr unsigned SIZE = 256;
  std::array<NoteEvent, SIZE> events_;
  std::atomic<unsigned> start_{0};
  std::atomic<unsigned> end_{0};
};

}  // namespace composer
