/// What differs from one operating system to the next, apart from the audio output.
#pragma once

#include <functional>
#include <memory>
#include <stdexcept>
#include <string>

#include "vst3.h"

namespace composer {

/// The plugin has no version for this computer's kind of processor.
struct WrongProcessor : std::runtime_error {
  using std::runtime_error::runtime_error;
};

/// The factory of the plugin at `path`. Its code stays loaded until the engine ends, because many
/// plugins can't be unloaded safely.
vst3::Factory* openPluginModule(const std::string& path);

class PluginWindow {
 public:
  virtual ~PluginWindow() = default;
  virtual void bringToFront() = 0;
};

/// Owns `view` from here on. `onClose` comes when the user closes it.
std::unique_ptr<PluginWindow> openPluginWindow(
    vst3::View* view, const std::string& title, std::function<void()> onClose);

/// Runs `tick` about 60 times a second on this thread, which has to be the main one, and whatever
/// `runOnMain` hands over, until `endMainLoop`.
void runMainLoop(std::function<void()> tick);
void endMainLoop();
/// Where no main loop runs, gives plugins a moment for what they put off until it would.
void letPluginsCatchUp();
/// Runs `work` on the main thread, and waits for it.
void runOnMain(const std::function<void()>& work);

}  // namespace composer
