#include <stdexcept>

#include "output.h"

namespace composer {

/// Stands in on systems whose audio output isn't supported yet.
std::unique_ptr<Output> openSpeakers(double, bool, Render) {
  throw std::runtime_error("no audio output on this system yet");
}

}  // namespace composer
