#include <algorithm>
#include <array>
#include <atomic>
#include <bit>
#include <chrono>
#include <cmath>
#include <cstring>
#include <map>
#include <stdexcept>
#include <string_view>
#include <thread>
#include <utility>

#include "engine.h"
#include "platform.h"
#include "plugin.h"
#include "vst3.h"

namespace composer {

namespace {

using namespace vst3;
using SteadyClock = std::chrono::steady_clock;

constexpr int32_t REALTIME = 0;
constexpr int32_t OFFLINE = 2;
constexpr int32_t FLOAT_SAMPLES = 0;
constexpr int MAX_BUSES = 32;
constexpr int MAX_EVENTS = 1024;
constexpr size_t TEXT_UNITS = 128;
/// More than any plugin needs. Everything else in the song has to wait this long.
constexpr double MAX_LATENCY_SECONDS = 1;
/// Some plugins say that they never fall silent.
constexpr double MAX_TAIL_SECONDS = 10;
constexpr auto REST_AFTER_CHANGE = std::chrono::milliseconds(500);
constexpr auto SETTLES_AFTER_OPENING = std::chrono::seconds(1);

void check(Result result, const char* step) {
  if (result != OK) throw std::runtime_error(std::string("the plugin failed at ") + step);
}

bool isUtf8(std::string_view text) {
  int rest = 0;
  for (const unsigned char byte : text) {
    const bool isInside = (byte & 0xC0) == 0x80;
    if (isInside != (rest > 0)) return false;
    if (isInside) rest -= 1;
    else if (byte >= 0x80) rest = byte >= 0xF0 ? 3 : byte >= 0xE0 ? 2 : 1;
  }
  return rest == 0;
}

/// As UTF-8. Some plugins put its bytes in the wider units one by one, with their sign, so those
/// are only taken apart again. Broken ones stay broken, unless all are half-width letters.
std::string toText(const char16_t* wide) {
  const std::u16string_view units(wide, std::find(wide, wide + TEXT_UNITS, u'\0'));
  const bool isBytes = std::all_of(
      units.begin(), units.end(), [](char16_t unit) { return unit < 0x80 || unit >= 0xFF80; });
  const bool hasAscii = std::any_of(units.begin(), units.end(), [](char16_t unit) { return unit < 0x80; });
  if (const std::string bytes(units.begin(), units.end()); isBytes && (hasAscii || isUtf8(bytes))) return bytes;
  std::string text;
  for (size_t at = 0; at < units.size(); at += 1) {
    uint32_t code = units[at];
    if (code < 0x80) {
      text += static_cast<char>(code);
      continue;
    }
    const bool isPair = code >= 0xD800 && code < 0xDC00 && at + 1 < units.size() &&
                        units[at + 1] >= 0xDC00 && units[at + 1] < 0xE000;
    if (isPair) code = 0x10000 + ((code - 0xD800) << 10) + (units[at += 1] - 0xDC00);
    else if (code >= 0xD800 && code < 0xE000) code = 0xFFFD;
    if (code >= 0x10000) text += {static_cast<char>(0xF0 | code >> 18), static_cast<char>(0x80 | (code >> 12 & 63))};
    else if (code >= 0x800) text += static_cast<char>(0xE0 | code >> 12);
    if (code >= 0x800) text += static_cast<char>(0x80 | (code >> 6 & 63));
    else text += static_cast<char>(0xC0 | code >> 6);
    text += static_cast<char>(0x80 | (code & 63));
  }
  return text;
}

/// A reference to a plugin's object, counted the plugin's way.
template <typename T>
class Ref {
 public:
  Ref() = default;
  Ref(const Ref&) = delete;
  Ref& operator=(const Ref&) = delete;
  ~Ref() {
    if (object_) object_->release();
  }
  /// For functions that hand out an object. Holds nothing before.
  void** out() { return reinterpret_cast<void**>(&object_); }
  T* operator->() const { return object_; }
  T* get() const { return object_; }
  explicit operator bool() const { return object_ != nullptr; }

 private:
  T* object_ = nullptr;
};

/// An object that belongs to the host and outlives the plugin's use of it.
template <typename Interface>
class Hosted : public Interface {
 public:
  Result queryInterface(const Id id, void** object) override {
    const bool isKnown = Interface::ID.is(id) || Unknown::ID.is(id);
    *object = isKnown ? this : nullptr;
    if (isKnown) this->addRef();
    return isKnown ? OK : NO_INTERFACE;
  }
  uint32_t addRef() override { return 1; }
  uint32_t release() override { return 1; }
};

/// An object the plugin asks for, which goes when the plugin is done with it.
template <typename Interface>
class Counted : public Hosted<Interface> {
 public:
  virtual ~Counted() = default;
  uint32_t addRef() override { return ++references_; }
  uint32_t release() override {
    const uint32_t left = --references_;
    if (left == 0) delete this;
    return left;
  }

 private:
  std::atomic<uint32_t> references_{1};
};

class Bytes : public Hosted<Stream> {
 public:
  Bytes() = default;
  explicit Bytes(std::vector<char> data) : data(std::move(data)) {}

  Result read(void* buffer, int32_t size, int32_t* done) override {
    if (size < 0) return FALSE_RESULT;
    const size_t count = std::min<size_t>(size, data.size() - std::min(at_, data.size()));
    if (count > 0) std::memcpy(buffer, data.data() + at_, count);
    at_ += count;
    if (done) *done = static_cast<int32_t>(count);
    return OK;
  }
  Result write(void* buffer, int32_t size, int32_t* done) override {
    if (size < 0) return FALSE_RESULT;
    if (at_ + size > data.size()) data.resize(at_ + size);
    if (size > 0) std::memcpy(data.data() + at_, buffer, size);
    at_ += size;
    if (done) *done = size;
    return OK;
  }
  Result seek(int64_t position, int32_t from, int64_t* result) override {
    const size_t base = from == 1 ? at_ : from == 2 ? data.size() : 0;
    const int64_t next = static_cast<int64_t>(base) + position;
    if (next < 0) return FALSE_RESULT;
    at_ = static_cast<size_t>(next);
    return tell(result);
  }
  Result tell(int64_t* position) override {
    if (position) *position = static_cast<int64_t>(at_);
    return OK;
  }

  std::vector<char> data;

 private:
  size_t at_ = 0;
};

class Attributes : public Counted<AttributeList> {
 public:
  Result setInt(const char* id, int64_t value) override { return ints_[id] = value, OK; }
  Result getInt(const char* id, int64_t& value) override { return find(ints_, id, value); }
  Result setFloat(const char* id, double value) override { return floats_[id] = value, OK; }
  Result getFloat(const char* id, double& value) override { return find(floats_, id, value); }
  Result setString(const char* id, const char16_t* value) override { return strings_[id] = value, OK; }
  Result getString(const char* id, char16_t* text, uint32_t bytes) override {
    std::u16string value;
    if (bytes < 2 || find(strings_, id, value) != OK) return FALSE_RESULT;
    const size_t length = std::min<size_t>(value.size(), bytes / 2 - 1);
    std::copy_n(value.begin(), length, text);
    text[length] = 0;
    return OK;
  }
  Result setBinary(const char* id, const void* bytes, uint32_t size) override {
    const auto* first = static_cast<const char*>(bytes);
    binaries_[id].assign(first, first + size);
    return OK;
  }
  Result getBinary(const char* id, const void*& bytes, uint32_t& size) override {
    const auto found = binaries_.find(id);
    if (found == binaries_.end()) return FALSE_RESULT;
    bytes = found->second.data();
    size = static_cast<uint32_t>(found->second.size());
    return OK;
  }

 private:
  template <typename Value>
  static Result find(const std::map<std::string, Value>& values, const char* id, Value& value) {
    const auto found = values.find(id);
    if (found == values.end()) return FALSE_RESULT;
    value = found->second;
    return OK;
  }

  std::map<std::string, int64_t> ints_;
  std::map<std::string, double> floats_;
  std::map<std::string, std::u16string> strings_;
  std::map<std::string, std::vector<char>> binaries_;
};

class HostMessage : public Counted<Message> {
 public:
  ~HostMessage() override { attributes_->release(); }
  const char* getMessageId() override { return id_.c_str(); }
  void setMessageId(const char* id) override { id_ = id ? id : ""; }
  AttributeList* getAttributes() override { return attributes_; }

 private:
  std::string id_;
  Attributes* attributes_ = new Attributes;
};

class Host : public Hosted<HostApplication> {
 public:
  Result getName(String128 name) override {
    std::memcpy(name, u"Composer", sizeof(u"Composer"));
    return OK;
  }
  Result createInstance(Id classId, Id, void** object) override {
    if (Message::ID.is(classId)) return *object = static_cast<Message*>(new HostMessage), OK;
    const bool isList = AttributeList::ID.is(classId);
    *object = isList ? static_cast<AttributeList*>(new Attributes) : nullptr;
    return isList ? OK : NO_INTERFACE;
  }
};

Host host;

class NoteList : public Hosted<EventList> {
 public:
  NoteList() { events_.reserve(MAX_EVENTS); }

  /// The ones in the `frames` from `start` on.
  void fill(const std::vector<NoteEvent>& notes, int start, int frames) {
    events_.clear();
    for (const auto& note : notes) {
      if (note.offset < start || note.offset >= start + frames) continue;
      Event event{};
      event.offset = note.offset - start;
      const auto pitch = static_cast<int16_t>(note.pitch);
      if (note.isOn) {
        event.type = Event::NOTE_ON;
        event.on = {0, pitch, 0, note.velocity, 0, -1};
      } else {
        event.type = Event::NOTE_OFF;
        event.off = {0, pitch, 0, -1, 0};
      }
      addEvent(event);
    }
  }
  void clear() { events_.clear(); }

  int32_t getEventCount() override { return static_cast<int32_t>(events_.size()); }
  Result getEvent(int32_t index, Event& event) override {
    if (index < 0 || index >= getEventCount()) return FALSE_RESULT;
    event = events_[index];
    return OK;
  }
  Result addEvent(Event& event) override {
    if (events_.size() == MAX_EVENTS) return FALSE_RESULT;
    events_.push_back(event);
    return OK;
  }

 private:
  std::vector<Event> events_;
};

struct KnobMove {
  uint32_t id;
  double value;
};

/// Carries moves of the plugin's knobs from its window to its sound without a lock.
class KnobMoves {
 public:
  void push(KnobMove move) {
    const size_t end = end_.load(std::memory_order_relaxed);
    if (end - start_.load(std::memory_order_acquire) == moves_.size()) return;
    moves_[end % moves_.size()] = move;
    end_.store(end + 1, std::memory_order_release);
  }
  bool pop(KnobMove& move) {
    const size_t start = start_.load(std::memory_order_relaxed);
    if (start == end_.load(std::memory_order_acquire)) return false;
    move = moves_[start % moves_.size()];
    start_.store(start + 1, std::memory_order_release);
    return true;
  }

 private:
  std::array<KnobMove, 4096> moves_;
  std::atomic<size_t> start_{0};
  std::atomic<size_t> end_{0};
};

class KnobQueue : public Hosted<ParameterQueue> {
 public:
  uint32_t getParameterId() override { return move.id; }
  int32_t getPointCount() override { return 1; }
  Result getPoint(int32_t index, int32_t& offset, double& value) override {
    if (index != 0) return FALSE_RESULT;
    offset = 0;
    value = move.value;
    return OK;
  }
  Result addPoint(int32_t, double value, int32_t& index) override {
    move.value = value;
    index = 0;
    return OK;
  }

  KnobMove move{};
};

/// One value for each knob that moved in a block. Never grows, since it is used on the audio thread.
class KnobChanges : public Hosted<ParameterChanges> {
 public:
  void take(KnobMoves& moves) {
    count_ = 0;
    KnobMove move;
    while (count_ < static_cast<int32_t>(queues_.size()) && moves.pop(move)) {
      add(move);
    }
  }
  /// False if there is no room for it.
  bool add(KnobMove move) {
    int32_t index;
    auto* queue = static_cast<KnobQueue*>(addParameterData(move.id, index));
    if (queue) queue->move = move;
    return queue != nullptr;
  }
  void clear() { count_ = 0; }

  int32_t getParameterCount() override { return count_; }
  ParameterQueue* getParameterData(int32_t index) override {
    return index >= 0 && index < count_ ? &queues_[index] : nullptr;
  }
  ParameterQueue* addParameterData(const uint32_t& id, int32_t& index) override {
    for (index = 0; index < count_; index += 1) {
      if (queues_[index].move.id == id) return &queues_[index];
    }
    if (count_ == static_cast<int32_t>(queues_.size())) return nullptr;
    queues_[index].move = {id, 0};
    count_ += 1;
    return &queues_[index];
  }

 private:
  std::array<KnobQueue, 128> queues_;
  int32_t count_ = 0;
};

/// Which values the song last gave to knobs, so that it only moves the ones that have to. In between,
/// they are the user's to turn.
class GivenValues {
 public:
  bool has(KnobMove move) const {
    const auto* known = find(move.id);
    return known && known->value == move.value;
  }
  void note(KnobMove move) {
    if (auto* known = const_cast<KnobMove*>(find(move.id))) *known = move;
    else moves_[count_++ % moves_.size()] = move;
  }

 private:
  const KnobMove* find(uint32_t id) const {
    const auto* end = moves_.data() + std::min(count_, moves_.size());
    const auto* found = std::find_if(moves_.data(), end, [id](const KnobMove& move) { return move.id == id; });
    return found == end ? nullptr : found;
  }

  /// More than one song has at a time, since knobs can come and go. New ones replace the oldest.
  std::array<KnobMove, 4 * MAX_KNOBS> moves_;
  /// Ever noted, also those that were replaced.
  size_t count_ = 0;
};

/// The classes that make sound, with their indexes. The others are controls.
std::vector<std::pair<int32_t, ClassInfo>> soundClasses(Factory& factory) {
  std::vector<std::pair<int32_t, ClassInfo>> classes;
  for (int32_t index = 0; index < factory.countClasses(); index += 1) {
    ClassInfo info{};
    if (factory.getClassInfo(index, &info) != OK) continue;
    if (std::strcmp(info.category, "Audio Module Class") == 0) classes.emplace_back(index, info);
  }
  return classes;
}

std::string toHex(const Id& id) {
  constexpr char DIGITS[] = "0123456789abcdef";
  std::string text;
  for (const uint8_t byte : id) text += {DIGITS[byte >> 4], DIGITS[byte & 15]};
  return text;
}

ClassInfo findSoundClass(Factory& factory, const std::string& classId) {
  for (const auto& [_, info] : soundClasses(factory)) {
    if (classId.empty() || toHex(info.id) == classId) return info;
  }
  throw std::runtime_error("the plugin makes no sound");
}

class Vst3Plugin : public Plugin, private Hosted<ComponentHandler> {
 public:
  Vst3Plugin(
      const PluginChoice& choice, double sampleRate, bool isOffline, const std::vector<char>& state)
      : isEffect_(choice.kind == PluginKind::EFFECT),
        sampleRate_(sampleRate),
        mode_(isOffline ? OFFLINE : REALTIME) {
    create(*openPluginModule(choice.path), choice.classId);
    if (!state.empty()) restore(state);
    else copyStateToController();
    start();
  }

  ~Vst3Plugin() override {
    window_.reset();
    processor_->setProcessing(0);
    component_->setActive(0);
    if (componentEnd_ && controllerEnd_) {
      componentEnd_->disconnect(controllerEnd_.get());
      controllerEnd_->disconnect(componentEnd_.get());
    }
    controller_->setComponentHandler(nullptr);
    if (!isOneObject_) controller_->terminate();
    component_->terminate();
  }

  void process(const NoteBlock& block, float* left, float* right) override {
    // While it is being switched over, the sound goes past it.
    if (isBusy_.exchange(true, std::memory_order_acquire)) return;
    if (block.knobs && !block.knobs->empty()) {
      for (const auto& part : *block.parts) runPart(block, part, left, right);
    } else {
      run(block, 0, block.frames, left, right);
    }
    isBusy_.store(false, std::memory_order_release);
  }

  bool hasSidechain() const override { return sidechainChannels_ > 0; }

  void startSidechain() override {
    if (!hasSidechain() || isSidechainUsed_) return;
    // At most as long as it takes to fill one block. The audio thread never waits for this.
    while (isBusy_.exchange(true, std::memory_order_acquire)) std::this_thread::sleep_for(std::chrono::microseconds(100));
    processor_->setProcessing(0);
    component_->setActive(0);
    isSidechainUsed_ = component_->activateBus(AUDIO, INPUT, 1, 1) == OK && component_->setActive(1) == OK;
    if (!isSidechainUsed_) {
      // It plays on without, and isn't asked again.
      sidechainChannels_ = 0;
      component_->setActive(0);
      component_->activateBus(AUDIO, INPUT, 1, 0);
      component_->setActive(1);
    }
    processor_->setProcessing(1);
    isBusy_.store(false, std::memory_order_release);
    mayHaveNewLatency_ = mayHaveNewTail_ = true;
  }

  /// The size of the sound's part, that part, then the controller's part.
  std::vector<char> state() override {
    Bytes sound, controls;
    if (component_->getState(&sound) != OK) return {};
    if (controller_->getState(&controls) != OK) controls.data.clear();
    const auto soundSize = static_cast<uint32_t>(sound.data.size());
    std::vector<char> state(sizeof(soundSize));
    std::memcpy(state.data(), &soundSize, sizeof(soundSize));
    state.insert(state.end(), sound.data.begin(), sound.data.end());
    state.insert(state.end(), controls.data.begin(), controls.data.end());
    return state;
  }

  bool takeStart() override {
    if (!hasChanged_ && !isHeld_) return false;
    return !std::exchange(isStartTaken_, true);
  }

  bool takeChange() override {
    if (!hasChanged_ || isHeld_ || SteadyClock::now() - changedAt_ < REST_AFTER_CHANGE) return false;
    hasChanged_ = isStartTaken_ = false;
    return true;
  }

  KnobNews takeKnobs() override {
    KnobNews news;
    news.turned = std::exchange(turned_, {});
    std::reverse(news.turned.begin(), news.turned.end());
    if (!std::exchange(haveAllMoved_, false)) return news;
    forEachKnob([&](const ParameterInfo& info) {
      news.all.push_back({info.id, controller_->getParamNormalized(info.id)});
    });
    return news;
  }

  std::optional<double> takeLatency() override {
    if (!mayHaveNewLatency_.exchange(false)) return std::nullopt;
    const double latency = std::min(processor_->getLatencySamples() / sampleRate_, MAX_LATENCY_SECONDS);
    if (latency == latency_) return std::nullopt;
    latency_ = latency;
    return latency;
  }

  std::optional<double> takeTail() override {
    if (!mayHaveNewTail_.exchange(false)) return std::nullopt;
    const double tail = std::min(processor_->getTailSamples() / sampleRate_, MAX_TAIL_SECONDS);
    if (tail == tail_) return std::nullopt;
    tail_ = tail;
    return tail;
  }

  std::vector<PluginSetting> settings() override {
    std::vector<PluginSetting> settings;
    forEachKnob([&](const ParameterInfo& info) {
      const double value = controller_->getParamNormalized(info.id);
      settings.push_back({info.id, toText(info.title), toText(info.units), value, settingText(info.id, value)});
    });
    return settings;
  }

  std::string settingText(uint32_t id, double value) override {
    String128 text{};
    return controller_->getParamStringByValue(id, value, text) == OK ? toText(text) : "";
  }

  void changeSetting(uint32_t id, double value) override {
    controller_->setParamNormalized(id, value);
    moves_.push({id, value});
  }

  void openWindow(const std::string& title) override {
    if (window_) return window_->bringToFront();
    openedAt_ = SteadyClock::now();
    hasTouched_ = false;
    View* view = controller_->createView("editor");
    if (!view) throw std::runtime_error("the plugin has no window");
    window_ = openPluginWindow(view, title, [this] { window_.reset(); });
  }

  bool hasWindow() const override { return window_ != nullptr; }

 private:
  template <typename Use>
  void forEachKnob(Use use) {
    constexpr int32_t NOT_A_KNOB =
        ParameterInfo::IS_HIDDEN | ParameterInfo::IS_PROGRAM_CHANGE | ParameterInfo::IS_BYPASS;
    for (int32_t index = 0; index < controller_->getParameterCount(); index += 1) {
      ParameterInfo info{};
      if (controller_->getParameterInfo(index, info) != OK) continue;
      if (info.flags & ParameterInfo::CAN_AUTOMATE && !(info.flags & NOT_A_KNOB)) use(info);
    }
  }

  /// Many plugins only look at their knobs once for each block they get, so while one moves, they
  /// get shorter ones.
  void runPart(const NoteBlock& block, const Part& part, float* left, float* right) {
    for (int done = 0; done < part.frames;) {
      const int rest = part.frames - done;
      const auto place = part.place.after(done);
      const bool moves = std::any_of(block.knobs->begin(), block.knobs->end(), [&](const Knob& knob) {
        return knob.setting.movesIn(place, rest);
      });
      const int frames = moves ? std::min(rest, BROWSER_BLOCK_FRAMES) : rest;
      run(block, part.offset + done, frames, left, right, &place);
      done += frames;
    }
  }

  void giveKnobs(const Knobs& knobs, const Place& place) {
    for (const auto& knob : knobs) {
      const KnobMove move{knob.id, knob.at(place)};
      if (!given_.has(move) && changes_.add(move)) given_.note(move);
    }
  }

  /// Plays `frames` of the block from `start` on. The song's knobs are where they are at `place`.
  void run(
      const NoteBlock& block, int start, int frames, float* left, float* right, const Place* place = nullptr) {
    left += start;
    right += start;
    // Only the first output is heard. The others need somewhere to go.
    float* main[2] = {left, right};
    float* spare[2] = {spare_[0].data(), spare_[1].data()};
    float* silent[2] = {silence_.data(), silence_.data()};
    float* source[2] = {source_[0].data(), source_[1].data()};
    float* sidechain[2] = {sidechain_[0].data(), sidechain_[1].data()};
    for (int bus = 0; bus < inputCount_; bus += 1) inputs_[bus] = {2, 3, silent};
    for (int bus = 0; bus < outputCount_; bus += 1) outputs_[bus] = {2, 0, bus == 0 ? main : spare};
    outputs_[0].channels = outputChannels_;
    if (isEffect_) {
      // Its first input is what it works on.
      inputs_[0] = {inputChannels_, 0, source};
      for (int side = 0; side < 2; side += 1) std::copy_n(main[side], frames, source[side]);
      if (inputChannels_ == 1) {
        for (int frame = 0; frame < frames; frame += 1) {
          source[0][frame] = (left[frame] + right[frame]) / 2;
        }
      }
      if (isSidechainUsed_) inputs_[1].channels = sidechainChannels_;
      if (block.sidechain[0] && isSidechainUsed_) {
        inputs_[1] = {sidechainChannels_, 0, sidechain};
        for (int side = 0; side < 2; side += 1) std::copy_n(block.sidechain[side] + start, frames, sidechain[side]);
        if (sidechainChannels_ == 1) {
          for (int frame = 0; frame < frames; frame += 1) {
            sidechain[0][frame] = (sidechain[0][frame] + sidechain[1][frame]) / 2;
          }
        }
      }
    }

    Context context{};
    context.state = Context::HAS_BEAT | Context::HAS_TEMPO | (block.isPlaying ? Context::PLAYING : 0u);
    context.sampleRate = sampleRate_;
    context.beat = block.beat + start * block.tempo / (60 * sampleRate_);
    context.tempo = block.tempo;
    context.songFrame = std::llround(context.beat * 60 / block.tempo * sampleRate_);

    notes_.fill(block.events, start, frames);
    changes_.take(moves_);
    if (place) giveKnobs(*block.knobs, *place);
    outputNotes_.clear();
    outputChanges_.clear();
    ProcessData data{mode_, FLOAT_SAMPLES, frames, inputCount_, outputCount_,
                     inputs_,  outputs_,      &changes_,    &outputChanges_,
                     &notes_,  &outputNotes_, &context};
    const bool isDone = processor_->process(data) == OK;
    if (changes_.getParameterCount() > 0) mayHaveNewTail_ = true;
    if (outputChannels_ == 1) std::copy_n(left, frames, right);
    // A plugin's broken sample would silence the whole mix for good.
    for (float* side : main) {
      std::replace_if(side, side + frames, [=](float x) { return !isDone || !std::isfinite(x); }, 0.f);
    }
  }

  void create(Factory& factory, const std::string& classId) {
    const ClassInfo info = findSoundClass(factory, classId);
    const auto make = [&factory](const Id& classId, const Uid& interfaceId, void** object) {
      return factory.createInstance(
          reinterpret_cast<const char*>(classId), reinterpret_cast<const char*>(interfaceId.bytes), object);
    };
    check(make(info.id, Component::ID, component_.out()), "creating it");
    check(component_->initialize(&host), "starting it");
    check(component_->queryInterface(AudioProcessor::ID.bytes, processor_.out()), "finding its sound");

    isOneObject_ = component_->queryInterface(Controller::ID.bytes, controller_.out()) == OK && controller_;
    if (!isOneObject_) {
      Id controllerId;
      check(component_->getControllerClassId(controllerId), "finding its controls");
      check(make(controllerId, Controller::ID, controller_.out()), "creating its controls");
      check(controller_->initialize(&host), "starting its controls");
      if (component_->queryInterface(ConnectionPoint::ID.bytes, componentEnd_.out()) == OK &&
          controller_->queryInterface(ConnectionPoint::ID.bytes, controllerEnd_.out()) == OK) {
        componentEnd_->connect(controllerEnd_.get());
        controllerEnd_->connect(componentEnd_.get());
      }
    }
    controller_->setComponentHandler(this);

    if (!isEffect_ && component_->getBusCount(EVENTS, INPUT) == 0) throw std::runtime_error("not an instrument");
    inputCount_ = std::min(component_->getBusCount(AUDIO, INPUT), MAX_BUSES);
    outputCount_ = std::min(component_->getBusCount(AUDIO, OUTPUT), MAX_BUSES);
    if (outputCount_ == 0) throw std::runtime_error("the plugin makes no sound");
    if (isEffect_ && inputCount_ == 0) throw std::runtime_error("not an effect");
  }

  /// How many channels the first bus has, once the plugin has settled on that.
  int32_t channelsOf(int32_t direction) {
    constexpr uint64_t STEREO = 3;
    uint64_t speakers = STEREO;
    if (processor_->getBusArrangement(direction, 0, speakers) != OK || speakers == STEREO) return 2;
    // Mono effects work on both sides together.
    if (isEffect_ && std::popcount(speakers) == 1) return 1;
    throw std::runtime_error("the plugin is not in stereo");
  }

  void start() {
    constexpr uint64_t STEREO = 3;
    std::vector<uint64_t> ins(inputCount_, STEREO), outs(outputCount_, STEREO);
    // A plugin may turn this down and keep its own. All that matters is the first of each.
    processor_->setBusArrangements(ins.data(), inputCount_, outs.data(), outputCount_);
    outputChannels_ = channelsOf(OUTPUT);
    if (isEffect_) inputChannels_ = channelsOf(INPUT);
    if (isEffect_ && inputCount_ > 1) {
      uint64_t speakers = STEREO;
      processor_->getBusArrangement(INPUT, 1, speakers);
      const int channels = std::popcount(speakers);
      sidechainChannels_ = channels <= 2 ? channels : 0;
    }
    Setup setup{mode_, FLOAT_SAMPLES, MAX_BLOCK_FRAMES, sampleRate_};
    check(processor_->setupProcessing(setup), "setting up its sound");
    component_->activateBus(AUDIO, OUTPUT, 0, 1);
    if (isEffect_) component_->activateBus(AUDIO, INPUT, 0, 1);
    if (component_->getBusCount(EVENTS, INPUT) > 0) component_->activateBus(EVENTS, INPUT, 0, 1);
    check(component_->setActive(1), "turning it on");
    // Many plugins answer that they don't care.
    processor_->setProcessing(1);
  }

  void copyStateToController() {
    Bytes sound;
    if (component_->getState(&sound) != OK) return;
    Bytes copy(std::move(sound.data));
    controller_->setComponentState(&copy);
  }

  void restore(const std::vector<char>& state) {
    uint32_t soundSize = 0;
    if (state.size() < sizeof(soundSize)) throw std::runtime_error("the plugin's saved sound is damaged");
    std::memcpy(&soundSize, state.data(), sizeof(soundSize));
    if (soundSize > state.size() - sizeof(soundSize)) {
      throw std::runtime_error("the plugin's saved sound is damaged");
    }
    const auto soundStart = state.begin() + sizeof(soundSize);
    const std::vector<char> sound(soundStart, soundStart + soundSize);
    Bytes forComponent(sound), forController(sound);
    check(component_->setState(&forComponent), "loading its saved sound");
    controller_->setComponentState(&forController);
    Bytes controls(std::vector<char>(soundStart + soundSize, state.end()));
    if (!controls.data.empty()) controller_->setState(&controls);
  }

  /// Many plugins also report changes while they load or open their window.
  bool isUsersDoing() const {
    return openedAt_ && (hasTouched_ || SteadyClock::now() - *openedAt_ > SETTLES_AFTER_OPENING);
  }

  void noteChange() {
    mayHaveNewTail_ = true;
    if (!isUsersDoing()) return;
    hasChanged_ = true;
    changedAt_ = SteadyClock::now();
  }

  // The plugin's window reports what the user does.
  Result beginEdit(uint32_t) override { return isHeld_ = hasTouched_ = openedAt_.has_value(), OK; }
  Result performEdit(uint32_t id, double value) override {
    moves_.push({id, value});
    if (isUsersDoing()) {
      std::erase_if(turned_, [id](const KnobNews::Value& other) { return other.id == id; });
      turned_.push_back({id, value});
    }
    noteChange();
    return OK;
  }
  Result endEdit(uint32_t) override {
    isHeld_ = false;
    noteChange();
    return OK;
  }
  /// Comes when a preset is picked, among others.
  Result restartComponent(int32_t flags) override {
    if (flags & LATENCY_CHANGED) mayHaveNewLatency_ = true;
    if (flags & VALUES_CHANGED && isUsersDoing()) haveAllMoved_ = true;
    noteChange();
    return OK;
  }

  const bool isEffect_;
  const double sampleRate_;
  const int32_t mode_;
  Ref<Component> component_;
  Ref<AudioProcessor> processor_;
  Ref<Controller> controller_;
  Ref<ConnectionPoint> componentEnd_;
  Ref<ConnectionPoint> controllerEnd_;
  bool isOneObject_ = false;
  int32_t inputCount_ = 0;
  int32_t outputCount_ = 0;
  int32_t inputChannels_ = 2;
  int32_t outputChannels_ = 2;
  /// Of its second input. Zero without one.
  int32_t sidechainChannels_ = 0;
  bool isSidechainUsed_ = false;
  /// Held by whoever uses its sound: the audio thread, or the main thread to switch it over.
  std::atomic<bool> isBusy_{false};
  std::unique_ptr<PluginWindow> window_;

  /// When its window opened last.
  std::optional<SteadyClock::time_point> openedAt_;
  /// Whether the user has taken hold of a knob since.
  bool hasTouched_ = false;
  bool hasChanged_ = false;
  bool isHeld_ = false;
  bool isStartTaken_ = false;
  /// Since the last report, by the user's hand, the latest last. And whether something else has moved them too.
  std::vector<KnobNews::Value> turned_;
  bool haveAllMoved_ = false;
  SteadyClock::time_point changedAt_;
  double latency_ = 0;
  std::atomic<bool> mayHaveNewLatency_{true};
  double tail_ = 0;
  std::atomic<bool> mayHaveNewTail_{true};
  KnobMoves moves_;

  // Audio thread.
  NoteList notes_, outputNotes_;
  KnobChanges changes_, outputChanges_;
  GivenValues given_;
  AudioBus inputs_[MAX_BUSES]{};
  AudioBus outputs_[MAX_BUSES]{};
  std::array<float, MAX_BLOCK_FRAMES> silence_{};
  std::array<float, MAX_BLOCK_FRAMES> spare_[2];
  /// What an effect works on.
  std::array<float, MAX_BLOCK_FRAMES> source_[2];
  std::array<float, MAX_BLOCK_FRAMES> sidechain_[2];
};

}  // namespace

std::unique_ptr<Plugin> loadPlugin(
    const PluginChoice& choice, double sampleRate, bool isOffline, const std::vector<char>& state) {
  return std::make_unique<Vst3Plugin>(choice, sampleRate, isOffline, state);
}

std::vector<PluginClass> listPluginClasses(const std::string& path) {
  Factory& factory = *openPluginModule(path);
  Ref<Factory2> described;
  const bool isDescribed = factory.queryInterface(Factory2::ID.bytes, described.out()) == OK && described;
  std::vector<PluginClass> classes;
  for (const auto& [index, info] : soundClasses(factory)) {
    ClassInfo2 details{};
    const bool isInstrument = isDescribed && described->getClassInfo2(index, &details) == OK &&
                              std::strstr(details.subCategories, "Instrument") != nullptr;
    classes.push_back({toHex(info.id), info.name, isInstrument ? PluginKind::INSTRUMENT : PluginKind::EFFECT});
  }
  return classes;
}

}  // namespace composer
