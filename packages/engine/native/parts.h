#pragma once

#include <optional>

#include "setting.h"

namespace composer {

/// Part of a block that plays one stretch of the song.
struct Part {
  int offset, frames;
  Place place;
  /// Set where devices pick up their place in the song: as soon as playback is asked for, in
  /// time to get there by the first beat, and wherever a pass begins.
  std::optional<double> movesTo;
};

/// A block, split where passes begin. None begin so close together that there are more.
struct Parts {
  /// Of the block, in frames since the engine started.
  long long clock = 0;
  Part items[5];
  int count = 0;
  const Part* begin() const { return items; }
  const Part* end() const { return items + count; }
  int frames() const { return count == 0 ? 0 : items[count - 1].offset + items[count - 1].frames; }
};

}  // namespace composer
