// A tiny VST3 instrument for the tests. While notes are held it puts out the sum of their
// velocities, times a level. That is all it saves, unless it is told to put its sound out some
// frames late, as plugins do that look ahead. It also has a color, which can't be heard.
//
// It is its own controller, so both ask it for the same state.

#include <atomic>
#include <cmath>
#include <cstring>
#include <string>

#include "../native/vst3.h"

using namespace vst3;

namespace {

constexpr Uid CLASS_ID{0x436F6D70, 0x6F736572, 0x54657374, 0x506C7567};
constexpr Uid EFFECT_ID{0x436F6D70, 0x6F736572, 0x54657374, 0x45666665};

class TestPlugin : public Component, public AudioProcessor, public Controller {
 public:
  virtual ~TestPlugin() = default;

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
    shownLevel_ = level;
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
    applyChanges(data);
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
  int32_t getParameterCount() override { return 3; }
  Result getParameterInfo(int32_t index, ParameterInfo& info) override {
    info = {};
    info.id = index;
    info.flags = index == CONTROLLER ? 0 : ParameterInfo::CAN_AUTOMATE;
    write(info.title, index == LEVEL ? u"Level" : index == COLOR ? u"Color" : u"CC1");
    write(info.units, index == LEVEL ? u"%" : u"\uFF80");
    return OK;
  }
  /// A dash and an infinity sign for no level, the way that some plugins get it wrong.
  Result getParamStringByValue(uint32_t id, double value, String128 text) override {
    if (id == LEVEL) {
      const auto number = std::to_string(std::lround(value * 100));
      write(text, value > 0 ? std::u16string(number.begin(), number.end()) : u"-\uFFE2\uFF88\uFF9E");
      return OK;
    }
    // Some plugins read past the end of their own menu.
    if (value == 1) return write(text, u"R\uFFB8~"), id == COLOR ? OK : FALSE_RESULT;
    write(text, value < 0.5 ? u"Gr\u00FCn \U0001F33F" : u"\u20AC \"Rot\"");
    return id == COLOR ? OK : FALSE_RESULT;
  }
  Result getParamValueByString(uint32_t, char16_t*, double&) override { return FALSE_RESULT; }
  double normalizedParamToPlain(uint32_t, double value) override { return value; }
  double plainParamToNormalized(uint32_t, double value) override { return value; }
  double getParamNormalized(uint32_t id) override { return id == LEVEL ? shownLevel_ : color_; }
  Result setParamNormalized(uint32_t id, double value) override {
    return (id == LEVEL ? shownLevel_ : color_) = value, OK;
  }
  /// Says that it has changed right away, as some plugins do.
  Result setComponentHandler(ComponentHandler* handler) override {
    handler_ = handler;
    return handler ? handler->restartComponent(0) : OK;
  }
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

 protected:
  static constexpr uint32_t MAX_LATENCY = 4096;
  /// The color changes nothing in the sound. The last one stands for a MIDI controller.
  enum Setting : uint32_t { LEVEL, COLOR, CONTROLLER };

  void applyChanges(ProcessData& data) {
    for (int32_t index = 0; index < data.inputChanges->getParameterCount(); index += 1) {
      auto* queue = data.inputChanges->getParameterData(index);
      int32_t offset;
      double value;
      if (queue->getParameterId() == LEVEL && queue->getPoint(0, offset, value) == OK) {
        level_ = static_cast<float>(value);
      }
    }
  }

  static void write(String128 target, const std::u16string& text) {
    target[text.copy(target, 127)] = 0;
  }

  std::atomic<uint32_t> references_{1};
  ComponentHandler* handler_ = nullptr;
  std::atomic<float> level_{1};
  double shownLevel_ = 1;
  double color_ = 0;
  std::atomic<uint32_t> latency_{0};
  float held_[128] = {};
  float sums_[MAX_LATENCY] = {};
  uint32_t now_ = 0;
};

/// An effect beside it, with the same settings. The left side comes out at its level, and late. On
/// the right it says which beat it is, in hundredths, while the song plays. If it has a side chain,
/// it takes the left side of that away from its input.
class TestEffect final : public TestPlugin {
 public:
  int32_t getBusCount(int32_t type, int32_t direction) override {
    return type != AUDIO ? 0 : direction == INPUT ? 2 : 1;
  }
  /// Real plugins don't allow this while they are on either.
  Result activateBus(int32_t, int32_t direction, int32_t index, uint8_t isActive) override {
    if (isOn_) return FALSE_RESULT;
    if (direction == INPUT && index == 1) hasSidechain_ = isActive;
    return OK;
  }
  Result setActive(uint8_t isOn) override { return isOn_ = isOn, OK; }
  /// The louder, the longer.
  uint32_t getTailSamples() override { return static_cast<uint32_t>(4800 * level_); }
  Result process(ProcessData& data) override {
    applyChanges(data);
    for (int32_t frame = 0; frame < data.frames; frame += 1) {
      const float taken = hasSidechain_ ? data.inputs[1].buffers[0][frame] : 0;
      sums_[now_ % MAX_LATENCY] = data.inputs[0].buffers[0][frame] - taken;
      const float late = sums_[(now_ + MAX_LATENCY - latency_) % MAX_LATENCY];
      now_ += 1;
      const auto& context = *data.context;
      const double beat = context.beat + frame / context.sampleRate * context.tempo / 60;
      data.outputs[0].buffers[0][frame] = late * level_;
      data.outputs[0].buffers[1][frame] =
          context.state & Context::PLAYING ? static_cast<float>(beat / 100) : 0;
    }
    return OK;
  }

 private:
  bool isOn_ = false;
  bool hasSidechain_ = false;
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
  int32_t countClasses() override { return 2; }
  Result getClassInfo(int32_t index, ClassInfo* info) override {
    *info = {};
    std::memcpy(info->id, (index == 0 ? CLASS_ID : EFFECT_ID).bytes, sizeof(info->id));
    std::strcpy(info->category, "Audio Module Class");
    std::strcpy(info->name, index == 0 ? "Composer test" : "Composer test effect");
    return OK;
  }
  Result getClassInfo2(int32_t index, ClassInfo2* info) override {
    *info = {};
    std::strcpy(info->subCategories, index == 0 ? "Instrument|Synth" : "Fx|Dynamics");
    return getClassInfo(index, info);
  }
  Result createInstance(const char* classId, const char*, void** object) override {
    const bool isEffect = std::memcmp(classId, EFFECT_ID.bytes, sizeof(Id)) == 0;
    *object = static_cast<Component*>(isEffect ? new TestEffect : new TestPlugin);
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
