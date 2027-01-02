#include <stdexcept>

#include "input.h"

namespace composer {

/// Stands in on systems whose audio input isn't supported yet.
std::unique_ptr<Input> openMicrophone(const std::string&, LiveInput&) {
  throw std::runtime_error("no audio input on this system yet");
}

}  // namespace composer
