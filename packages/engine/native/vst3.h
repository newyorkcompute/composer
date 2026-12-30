/// The part of the VST3 binary interface that an instrument host needs, declared from its
/// published layout. Method order and struct layout are the contract, so never reorder them.
#pragma once

#include <cstdint>
#include <cstring>

namespace vst3 {

using Id = uint8_t[16];
using Result = int32_t;
using String128 = char16_t[128];
constexpr Result OK = 0;
constexpr Result NO_INTERFACE = -1;
constexpr Result FALSE_RESULT = 1;

struct Uid {
  Id bytes;
  constexpr Uid(uint32_t a, uint32_t b, uint32_t c, uint32_t d)
      : bytes{at(a, 24), at(a, 16), at(a, 8), at(a, 0), at(b, 24), at(b, 16), at(b, 8), at(b, 0),
              at(c, 24), at(c, 16), at(c, 8), at(c, 0), at(d, 24), at(d, 16), at(d, 8), at(d, 0)} {}
  bool is(const Id other) const { return std::memcmp(bytes, other, sizeof(bytes)) == 0; }

 private:
  static constexpr uint8_t at(uint32_t word, int shift) {
    return static_cast<uint8_t>(word >> shift);
  }
};

struct Unknown {
  static constexpr Uid ID{0, 0, 0xC0000000, 0x46};
  virtual Result queryInterface(const Id id, void** object) = 0;
  virtual uint32_t addRef() = 0;
  virtual uint32_t release() = 0;
};

struct FactoryInfo {
  char vendor[64], url[256], email[128];
  int32_t flags;
};

struct ClassInfo {
  Id id;
  int32_t cardinality;
  char category[32], name[64];
};

struct Factory : Unknown {
  static constexpr Uid ID{0x7A4D811C, 0x52114A1F, 0xAED9D2EE, 0x0B43BF9F};
  virtual Result getFactoryInfo(FactoryInfo*) = 0;
  virtual int32_t countClasses() = 0;
  virtual Result getClassInfo(int32_t index, ClassInfo*) = 0;
  virtual Result createInstance(const char* classId, const char* interfaceId, void** object) = 0;
};

struct ClassInfo2 : ClassInfo {
  uint32_t flags;
  char subCategories[128], vendor[64], version[64], sdkVersion[64];
};

struct Factory2 : Factory {
  static constexpr Uid ID{0x0007B650, 0xF24B4C0B, 0xA464EDB9, 0xF00B2ABB};
  virtual Result getClassInfo2(int32_t index, ClassInfo2*) = 0;
};

static_assert(sizeof(ClassInfo) == 116 && sizeof(ClassInfo2) == 440);

struct PluginBase : Unknown {
  static constexpr Uid ID{0x22888DDB, 0x156E45AE, 0x8358B348, 0x08190625};
  virtual Result initialize(Unknown* host) = 0;
  virtual Result terminate() = 0;
};

struct Stream : Unknown {
  static constexpr Uid ID{0xC3BF6EA2, 0x30994752, 0x9B6BF990, 0x1EE33E9B};
  virtual Result read(void* buffer, int32_t size, int32_t* done) = 0;
  virtual Result write(void* buffer, int32_t size, int32_t* done) = 0;
  virtual Result seek(int64_t position, int32_t from, int64_t* result) = 0;
  virtual Result tell(int64_t* position) = 0;
};

enum MediaType : int32_t { AUDIO, EVENTS };
enum Direction : int32_t { INPUT, OUTPUT };

struct Component : PluginBase {
  static constexpr Uid ID{0xE831FF31, 0xF2D54301, 0x928EBBEE, 0x25697802};
  virtual Result getControllerClassId(Id) = 0;
  virtual Result setIoMode(int32_t) = 0;
  virtual int32_t getBusCount(int32_t type, int32_t direction) = 0;
  virtual Result getBusInfo(int32_t type, int32_t direction, int32_t index, void*) = 0;
  virtual Result getRoutingInfo(void*, void*) = 0;
  virtual Result activateBus(int32_t type, int32_t direction, int32_t index, uint8_t isActive) = 0;
  virtual Result setActive(uint8_t) = 0;
  virtual Result setState(Stream*) = 0;
  virtual Result getState(Stream*) = 0;
};

struct ParameterQueue : Unknown {
  static constexpr Uid ID{0x01263A18, 0xED074F6F, 0x98C9D356, 0x4686F9BA};
  virtual uint32_t getParameterId() = 0;
  virtual int32_t getPointCount() = 0;
  virtual Result getPoint(int32_t index, int32_t& offset, double& value) = 0;
  virtual Result addPoint(int32_t offset, double value, int32_t& index) = 0;
};

struct ParameterChanges : Unknown {
  static constexpr Uid ID{0xA4779663, 0x0BB64A56, 0xB44384A8, 0x466FEB9D};
  virtual int32_t getParameterCount() = 0;
  virtual ParameterQueue* getParameterData(int32_t index) = 0;
  virtual ParameterQueue* addParameterData(const uint32_t& id, int32_t& index) = 0;
};

struct NoteOn {
  int16_t channel, pitch;
  float tuning, velocity;
  int32_t length, noteId;
};

struct NoteOff {
  int16_t channel, pitch;
  float velocity;
  int32_t noteId;
  float tuning;
};

struct Event {
  enum Type : uint16_t { NOTE_ON, NOTE_OFF };
  int32_t bus, offset;
  double beat;
  uint16_t flags, type;
  union {
    NoteOn on;
    NoteOff off;
    /// The largest kind of event, which is not used here, decides the size.
    struct {
      uint64_t first;
      uint32_t second;
      const void* third;
    } other;
  };
};

struct EventList : Unknown {
  static constexpr Uid ID{0x3A2C4214, 0x346349FE, 0xB2C4F397, 0xB9695A44};
  virtual int32_t getEventCount() = 0;
  virtual Result getEvent(int32_t index, Event&) = 0;
  virtual Result addEvent(Event&) = 0;
};

struct Setup {
  int32_t mode, sampleSize, maxFrames;
  double sampleRate;
};

struct AudioBus {
  int32_t channels;
  uint64_t silenceFlags;
  float** buffers;
};

struct Context {
  enum State : uint32_t { PLAYING = 1 << 1, HAS_BEAT = 1 << 9, HAS_TEMPO = 1 << 10 };
  uint32_t state;
  double sampleRate;
  int64_t songFrame, systemTime, continuousFrame;
  double beat, barBeat, cycleStart, cycleEnd, tempo;
  int32_t beatsPerBar, beatUnit;
  uint8_t chordKey, chordRoot;
  int16_t chordMask;
  int32_t smpteOffset;
  uint32_t frameRate, frameRateFlags;
  int32_t framesToClock;
};

struct ProcessData {
  int32_t mode, sampleSize, frames, inputCount, outputCount;
  AudioBus *inputs, *outputs;
  ParameterChanges *inputChanges, *outputChanges;
  EventList *inputEvents, *outputEvents;
  Context* context;
};

static_assert(sizeof(Setup) == 24 && sizeof(AudioBus) == 24 && sizeof(ProcessData) == 80);
static_assert(sizeof(Event) == 48 && sizeof(Context) == 112);

struct AudioProcessor : Unknown {
  static constexpr Uid ID{0x42043F99, 0xB7DA453C, 0xA569E79D, 0x9AAEC33D};
  virtual Result setBusArrangements(uint64_t* in, int32_t ins, uint64_t* out, int32_t outs) = 0;
  virtual Result getBusArrangement(int32_t direction, int32_t index, uint64_t&) = 0;
  virtual Result canProcessSampleSize(int32_t) = 0;
  virtual uint32_t getLatencySamples() = 0;
  virtual Result setupProcessing(Setup&) = 0;
  virtual Result setProcessing(uint8_t) = 0;
  virtual Result process(ProcessData&) = 0;
  virtual uint32_t getTailSamples() = 0;
};

struct ComponentHandler : Unknown {
  /// Flags of `restartComponent`.
  static constexpr int32_t VALUES_CHANGED = 1 << 2;
  static constexpr int32_t LATENCY_CHANGED = 1 << 3;
  static constexpr Uid ID{0x93A0BEA3, 0x0BD045DB, 0x8E890B0C, 0xC1E46AC6};
  virtual Result beginEdit(uint32_t id) = 0;
  virtual Result performEdit(uint32_t id, double value) = 0;
  virtual Result endEdit(uint32_t id) = 0;
  virtual Result restartComponent(int32_t flags) = 0;
};

struct Rect {
  int32_t left, top, right, bottom;
};

struct View;

struct Frame : Unknown {
  static constexpr Uid ID{0x367FAF01, 0xAFA94693, 0x8D4DA2A0, 0xED0882A3};
  virtual Result resizeView(View*, Rect*) = 0;
};

struct View : Unknown {
  virtual Result isPlatformTypeSupported(const char*) = 0;
  virtual Result attached(void* parent, const char* type) = 0;
  virtual Result removed() = 0;
  virtual Result onWheel(float) = 0;
  virtual Result onKeyDown(char16_t, int16_t, int16_t) = 0;
  virtual Result onKeyUp(char16_t, int16_t, int16_t) = 0;
  virtual Result getSize(Rect*) = 0;
  virtual Result onSize(Rect*) = 0;
  virtual Result onFocus(uint8_t) = 0;
  virtual Result setFrame(Frame*) = 0;
  virtual Result canResize() = 0;
  virtual Result checkSizeConstraint(Rect*) = 0;
};

struct ParameterInfo {
  enum Flags : int32_t {
    CAN_AUTOMATE = 1,
    IS_HIDDEN = 1 << 4,
    IS_PROGRAM_CHANGE = 1 << 15,
    IS_BYPASS = 1 << 16,
  };
  uint32_t id;
  String128 title, shortTitle, units;
  int32_t stepCount;
  double defaultValue;
  int32_t unitId, flags;
};

static_assert(sizeof(ParameterInfo) == 792);

struct Controller : PluginBase {
  static constexpr Uid ID{0xDCD7BBE3, 0x7742448D, 0xA874AACC, 0x979C759E};
  virtual Result setComponentState(Stream*) = 0;
  virtual Result setState(Stream*) = 0;
  virtual Result getState(Stream*) = 0;
  virtual int32_t getParameterCount() = 0;
  virtual Result getParameterInfo(int32_t index, ParameterInfo&) = 0;
  virtual Result getParamStringByValue(uint32_t id, double value, String128) = 0;
  virtual Result getParamValueByString(uint32_t id, char16_t*, double& value) = 0;
  virtual double normalizedParamToPlain(uint32_t id, double) = 0;
  virtual double plainParamToNormalized(uint32_t id, double) = 0;
  virtual double getParamNormalized(uint32_t id) = 0;
  virtual Result setParamNormalized(uint32_t id, double) = 0;
  virtual Result setComponentHandler(ComponentHandler*) = 0;
  virtual View* createView(const char* name) = 0;
};

struct AttributeList : Unknown {
  static constexpr Uid ID{0x1E5F0AEB, 0xCC7F4533, 0xA2544011, 0x38AD5EE4};
  virtual Result setInt(const char* id, int64_t) = 0;
  virtual Result getInt(const char* id, int64_t&) = 0;
  virtual Result setFloat(const char* id, double) = 0;
  virtual Result getFloat(const char* id, double&) = 0;
  virtual Result setString(const char* id, const char16_t*) = 0;
  virtual Result getString(const char* id, char16_t*, uint32_t bytes) = 0;
  virtual Result setBinary(const char* id, const void*, uint32_t bytes) = 0;
  virtual Result getBinary(const char* id, const void*&, uint32_t& bytes) = 0;
};

struct Message : Unknown {
  static constexpr Uid ID{0x936F033B, 0xC6C047DB, 0xBB0882F8, 0x13C1E613};
  virtual const char* getMessageId() = 0;
  virtual void setMessageId(const char*) = 0;
  virtual AttributeList* getAttributes() = 0;
};

struct ConnectionPoint : Unknown {
  static constexpr Uid ID{0x70A4156F, 0x6E6E4026, 0x989148BF, 0xAA60D8D1};
  virtual Result connect(ConnectionPoint*) = 0;
  virtual Result disconnect(ConnectionPoint*) = 0;
  virtual Result notify(Message*) = 0;
};

struct HostApplication : Unknown {
  static constexpr Uid ID{0x58E595CC, 0xDB2D4969, 0x8B6AAF8C, 0x36A664E5};
  virtual Result getName(String128) = 0;
  virtual Result createInstance(Id classId, Id interfaceId, void** object) = 0;
};

}  // namespace vst3
