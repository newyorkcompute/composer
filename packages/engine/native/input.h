#pragma once

#include <memory>
#include <string>

#include "live-input.h"

namespace composer {

/// A microphone, or whatever else is plugged in, that writes to a `LiveInput` until it goes.
class Input {
 public:
  virtual ~Input() = default;
  /// Look up whether that is another device by now. Throws if it is gone.
  virtual void refresh() {}
  /// Whether it is the computer's own microphone.
  virtual bool isBuiltIn() { return false; }
};

/// The input with this name, as Chromium calls it, or for an empty one that of the computer's own
/// settings. Throws if there is none.
std::unique_ptr<Input> openMicrophone(const std::string& name, LiveInput& to);

/// A steady tone in real time without a device, for tests.
std::unique_ptr<Input> openTone(LiveInput& to);

}  // namespace composer
