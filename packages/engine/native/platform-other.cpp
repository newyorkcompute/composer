#include <dlfcn.h>

#include <chrono>
#include <condition_variable>
#include <filesystem>
#include <mutex>
#include <stdexcept>

#include "platform.h"

namespace composer {

vst3::Factory* openPluginModule(const std::string& path) {
#if defined(__aarch64__)
  const std::string folder = "aarch64-linux";
#else
  const std::string folder = "x86_64-linux";
#endif
  const auto name = std::filesystem::path(path).stem().string() + ".so";
  void* module = dlopen((path + "/Contents/" + folder + "/" + name).c_str(), RTLD_NOW);
  if (!module) throw std::runtime_error("no plugin there");
  using Entry = bool (*)(void*);
  using GetFactory = vst3::Factory* (*)();
  const auto entry = reinterpret_cast<Entry>(dlsym(module, "ModuleEntry"));
  const auto getFactory = reinterpret_cast<GetFactory>(dlsym(module, "GetPluginFactory"));
  if (!entry || !getFactory || !entry(module)) throw std::runtime_error("not a VST3 plugin");
  return getFactory();
}

std::unique_ptr<PluginWindow> openPluginWindow(
    vst3::View* view, const std::string&, std::function<void()>) {
  view->release();
  throw std::runtime_error("plugins can't show a window on this system yet");
}

namespace {
std::mutex mutex;
std::condition_variable changed;
const std::function<void()>* waiting = nullptr;
bool hasEnded = false;
}  // namespace

void runMainLoop(std::function<void()> tick) {
  std::unique_lock lock(mutex);
  auto nextTick = std::chrono::steady_clock::now();
  while (!hasEnded) {
    if (changed.wait_until(lock, nextTick, [] { return waiting || hasEnded; })) {
      if (!waiting) continue;
      (*waiting)();
      waiting = nullptr;
      changed.notify_all();
      continue;
    }
    tick();
    nextTick = std::chrono::steady_clock::now() + std::chrono::milliseconds(16);
  }
}

/// Called by work on the main thread, which holds the lock.
void endMainLoop() { hasEnded = true; }

void letPluginsCatchUp() {}

void runOnMain(const std::function<void()>& work) {
  std::unique_lock lock(mutex);
  waiting = &work;
  changed.notify_all();
  changed.wait(lock, [] { return !waiting; });
}

}  // namespace composer
