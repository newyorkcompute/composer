#pragma once

#include <cstddef>
#include <utility>
#include <vector>

namespace composer {

/// Plays sound a fixed number of frames later, so that it stays in time with channels whose
/// devices look ahead.
class HoldBack {
 public:
  explicit HoldBack(size_t frames) {
    for (auto& side : waiting_) side.resize(frames);
  }

  void process(float* left, float* right, int frames) {
    if (waiting_[0].empty()) return;
    for (int frame = 0; frame < frames; frame += 1) {
      std::swap(waiting_[0][next_], left[frame]);
      std::swap(waiting_[1][next_], right[frame]);
      next_ = (next_ + 1) % waiting_[0].size();
    }
  }

  /// Take over what still waits in another version of the song, if it waits as long.
  void continueFrom(const HoldBack& other) {
    if (waiting_[0].size() != other.waiting_[0].size()) return;
    for (int side = 0; side < 2; side += 1) waiting_[side] = other.waiting_[side];
    next_ = other.next_;
  }

 private:
  std::vector<float> waiting_[2];
  size_t next_ = 0;
};

}  // namespace composer
