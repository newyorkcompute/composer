// A tiny VST3 instrument for the tests. While notes are held it puts out the sum of their
// velocities, times a level. That is all it saves, unless it is told to put its sound out some
// frames late, as plugins do that look ahead.
//
// It is its own controller, so both ask it for the same state.

#include <atomic>
#include <cstring>

#include "../native/vst3.h"

using namespace vst3;

namespace {

constexpr Uid CLASS_ID{0x436F6D70, 0x6F736572, 0x54657374, 0x506C7567};

class TestPlugin final : public Component, public AudioProcessor, public Controller {
 public:
  Result queryInterface(const Id id, void** object) override {
    if (AudioProcessor::ID.is(id)) *object = static_cast<AudioProcessor*>(this);
    else if (Controller::ID.is(id)) *object = static_cast<Controller*>(this);
    else if (Component::ID.is(id) || Unknown::ID.is(id)) *object = static_cast<Component*>(this);
    else return *object = nullptr, NO_INTERFACE;
    addRef();
    return OK;
  }
  uint32_t addRef() override { return ++references_; }
  uint32_t release() override {
    const uint32_t left = --references_;
    if (left == 0) delete this;
    return left;
  }

  Result initialize(Unknown*) override { return OK; }
  Result terminate() override { return OK; }
  Result getControllerClassId(Id) override { return FALSE_RESULT; }
  Result setIoMode(int32_t) override { return OK; }
  int32_t getBusCount(int32_t type, int32_t direction) override {
    return type == AUDIO ? direction == OUTPUT : direction == INPUT;
  }
  Result getBusInfo(int32_t, int32_t, int32_t, void*) override { return FALSE_RESULT; }
  Result getRoutingInfo(void*, void*) override { return FALSE_RESULT; }
  Result activateBus(int32_t, int32_t, int32_t, uint8_t) override { return OK; }
  Result setActive(uint8_t) override { return OK; }
  Result setState(Stream* stream) override { 
    float level = 1;
    uint32_t latency = 0;
    const Result result = stream->read(&level, sizeof(level), nullptr);
    stream->read(&latency, sizeof(latency), nullptr);
    level_ = level;
    latency_ = latency % MAX_LATENCY;
    return result;
  }
  Result getState(Stream* stream) override {
    float level = level_;
    uint32_t latency = latency_;
    const Result result = stream->write(&level, sizeof(level), nullptr);
    return latency > 0 ? stream->write(&latency, sizeof(latency), nullptr) : result;
  }

  Result setBusArrangements(uint64_t*, int32_t, uint64_t*, int32_t) override { return OK; }
  Result getBusArrangement(int32_t, int32_t, uint64_t& speakers) override { return speakers = 3, OK; }
  Result canProcessSampleSize(int32_t) override { return OK; }
  uint32_t getLatencySamples() override { return latency_; }
  Result setupProcessing(Setup&) override { return OK; }
  Result setProcessing(uint8_t) override { return OK; }
  uint32_t getTailSamples() override { return 0; }
  Result process(ProcessData& data) override {
    const int32_t count = data.inputEvents->getEventCount();
    int32_t next = 0;
    for (int32_t frame = 0; frame < data.frames; frame += 1) {
      Event event;
      while (next < count && data.inputEvents->getEvent(next, event) == OK && event.offset <= frame) {
        if (event.type == Event::NOTE_ON) held_[event.on.pitch] += event.on.velocity;
        else held_[event.off.pitch] = 0;
        next += 1;
      }
      float sum = 0;
      for (const float velocity : held_) sum += velocity;
      sums_[now_ % MAX_LATENCY] = sum;
      const float late = sums_[(now_ + MAX_LATENCY - latency_) % MAX_LATENCY];
      now_ += 1;
      for (int side = 0; side < 2; side += 1) data.outputs[0].buffers[side][frame] = late * level_;
    }
    return OK;
  }

  Result setComponentState(Stream*) override { return OK; }
  int32_t getParameterCount() override { return 0; }
  Result getParameterInfo(int32_t, void*) override { return FALSE_RESULT; }
  Result getParamStringByValue(uint32_t, double, String128) override { return FALSE_RESULT; }
  Result getParamValueByString(uint32_t, char16_t*, double&) override { return FALSE_RESULT; }
  double normalizedParamToPlain(uint32_t, double value) override { return value; }
  double plainParamToNormalized(uint32_t, double value) override { return value; }
  double getParamNormalized(uint32_t) override { return 0; }
  Result setParamNormalized(uint32_t, double) override { return OK; }
  Result setComponentHandler(ComponentHandler* handler) override { return handler_ = handler, OK; }
  /// Stands in for a user who opens the window and turns the level down by half, which also
  /// doubles how late the sound comes.
  View* createView(const char*) override {
    handler_->beginEdit(0);
    level_ = level_ / 2;
    handler_->performEdit(0, level_);
    handler_->endEdit(0);
    if (latency_ > 0) {
      latency_ = 2 * latency_ % MAX_LATENCY;
      handler_->restartComponent(ComponentHandler::LATENCY_CHANGED);
    }
    return nullptr;
  }

 private:
  static constexpr uint32_t MAX_LATENCY = 4096;

  std::atomic<uint32_t> references_{1};
  ComponentHandler* handler_ = nullptr;
  std::atomic<float> level_{1};
  std::atomic<uint32_t> latency_{0};
  float held_[128] = {};
  float sums_[MAX_LATENCY] = {};
  uint32_t now_ = 0;
};

class TestFactory : public Factory2 {
 public:
  Result queryInterface(const Id id, void** object) override {
    const bool isKnown = Factory2::ID.is(id);
    *object = isKnown ? this : nullptr;
    return isKnown ? OK : NO_INTERFACE;
  }
  uint32_t addRef() override { return 1; }
  uint32_t release() override { return 1; }
  Result getFactoryInfo(FactoryInfo*) override { return FALSE_RESULT; }
  int32_t countClasses() override { return 1; }
  Result getClassInfo(int32_t, ClassInfo* info) override {
    *info = {};
    std::memcpy(info->id, CLASS_ID.bytes, sizeof(info->id));
    std::strcpy(info->category, "Audio Module Class");
    std::strcpy(info->name, "Composer test");
    return OK;
  }
  Result getClassInfo2(int32_t index, ClassInfo2* info) override {
    *info = {};
    std::strcpy(info->subCategories, "Instrument|Synth");
    return getClassInfo(index, info);
  }
  Result createInstance(const char*, const char*, void** object) override {
    *object = static_cast<Component*>(new TestPlugin);
    return OK;
  }
};

TestFactory factory;

}  // namespace

extern "C" {
__attribute__((visibility("default"))) bool bundleEntry(void*) { return true; }
__attribute__((visibility("default"))) bool ModuleEntry(void*) { return true; }
__attribute__((visibility("default"))) Factory* GetPluginFactory() { return &factory; }
}
