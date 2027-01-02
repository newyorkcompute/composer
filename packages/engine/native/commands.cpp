#include "commands.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstring>
#include <stdexcept>
#include <string>
#include <utility>

#include "platform.h"
#include "synth.h"

namespace composer {

namespace {
constexpr uint32_t MAX_SIDES = 2;
/// An hour at 192 kHz.
constexpr uint32_t MAX_AUDIO_FRAMES = 192000u * 3600u;
constexpr double MAX_SAMPLE_RATE = 384000;
/// A plugin sounds at most a second late. This is for the highest sample rate with every place for
/// one taken: an instrument, then 16 devices each on its track, a group, a shared effect and the mix.
constexpr double MAX_WAIT_FRAMES = MAX_SAMPLE_RATE * 65.;
constexpr uint32_t MAX_SETTING_STEPS = 1000;

void require(bool isTrue, const char* problem) {
  if (!isTrue) throw std::runtime_error(problem);
}

/// Puts the tracks that devices listen to before the ones with the devices.
std::vector<size_t> orderTracks(const std::vector<Track>& tracks) {
  enum class State { WAITING, STARTED, DONE };
  std::vector<State> states(tracks.size(), State::WAITING);
  std::vector<size_t> order;
  const auto add = [&](const auto& self, size_t index) -> void {
    if (states[index] == State::DONE) return;
    require(states[index] != State::STARTED, "tracks listen to each other in a circle");
    states[index] = State::STARTED;
    for (const auto& device : tracks[index].devices) {
      if (device.sidechain >= 0) self(self, static_cast<size_t>(device.sidechain));
    }
    states[index] = State::DONE;
    order.push_back(index);
  };
  for (size_t index = 0; index < tracks.size(); index += 1) add(add, index);
  return order;
}
}  // namespace

/// Reads little-endian values one after the other, as every machine we build for stores them.
class Commands::Reader {
 public:
  explicit Reader(const std::vector<char>& bytes) : bytes_(bytes) {}

  template <typename Value>
  Value next() {
    Value value;
    copy(&value, sizeof(Value));
    return value;
  }

  void copy(void* target, size_t size) {
    require(size <= remaining(), "message too short");
    std::memcpy(target, bytes_.data() + at_, size);
    at_ += size;
  }

  /// How many items follow, checked so that a bad message can't ask for all the memory.
  uint32_t count(size_t bytesPerItem) {
    const auto count = next<uint32_t>();
    require(count <= remaining() / bytesPerItem, "message too short");
    return count;
  }

  std::string text() {
    std::string text(count(1), '\0');
    copy(text.data(), text.size());
    return text;
  }

  /// How long something waits, in frames.
  size_t wait() {
    const auto frames = next<double>();
    require(frames >= 0 && frames <= MAX_WAIT_FRAMES, "bad wait");
    return static_cast<size_t>(std::llround(frames));
  }

  Setting setting(float least = -FLT_MAX, float most = FLT_MAX) {
    const auto value = [&] { return std::clamp(next<float>(), least, most); };
    Setting setting;
    setting.base = value();
    setting.points.resize(count(16));
    const CurvePoint* previous = nullptr;
    for (auto& point : setting.points) {
      point.at = next<double>();
      point.value = value();
      const auto shape = next<uint32_t>();
      require(shape < SHAPE_COUNT, "unknown curve");
      point.shape = static_cast<Shape>(shape);
      require(point.at >= (previous ? previous->at : 0), "curve out of order");
      const bool canGrow = previous && previous->value > 0 && point.value > 0;
      require(point.shape != Shape::EXPONENTIAL || canGrow, "bad curve");
      previous = &point;
    }
    return setting;
  }

  /// The ones of a plugin that the song moves.
  Knobs knobs() {
    Knobs knobs(count(20));
    require(knobs.size() <= MAX_KNOBS, "too many knobs");
    for (auto& knob : knobs) {
      knob.id = next<uint32_t>();
      knob.own = next<double>();
      require(knob.own >= 0 && knob.own <= 1, "bad value");
      knob.setting = setting(0, 1);
      knob.setting.base = static_cast<float>(knob.own);
    }
    return knobs;
  }

  int pitch() {
    const auto pitch = next<int32_t>();
    require(pitch >= 0 && pitch < 128, "no such pitch");
    return pitch;
  }

  float velocity() { return std::clamp(next<float>(), 0.f, 1.f); }

  /// A time in seconds that something can take.
  float duration() {
    const auto seconds = next<float>();
    require(seconds > 0, "bad time");
    return seconds;
  }

  Patch patch() {
    Patch patch;
    patch.level = next<float>();
    patch.attack = duration();
    patch.decay = duration();
    patch.sustain = next<float>();
    patch.release = duration();
    if (next<uint32_t>() != 0) {
      patch.filter = Patch::Filter{next<float>(), next<float>(), next<float>(), duration()};
    }
    patch.vibratoHz = next<float>();
    patch.vibratoCents = next<float>();
    patch.formants.resize(count(12));
    require(patch.formants.size() <= MAX_FORMANTS, "too many formants");
    for (auto& formant : patch.formants) formant = {next<float>(), next<float>(), next<float>()};
    patch.oscillators.resize(count(20));
    require(patch.oscillators.size() <= MAX_OSCILLATORS, "too many oscillators");
    for (auto& oscillator : patch.oscillators) {
      const auto wave = next<uint32_t>();
      require(wave < WAVE_COUNT, "unknown wave");
      oscillator = {static_cast<Wave>(wave), next<float>(), next<float>(), next<float>(), next<float>()};
    }
    return patch;
  }

  std::vector<Send> sends(size_t effectCount) {
    std::vector<Send> sends(count(16));
    for (auto& send : sends) {
      send.effect = next<int32_t>();
      require(send.effect >= 0 && static_cast<size_t>(send.effect) < effectCount, "no such effect");
      send.gain = next<float>();
      send.holdBack = wait();
    }
    return sends;
  }

  std::vector<char> rest() {
    const auto start = bytes_.begin() + static_cast<std::ptrdiff_t>(at_);
    at_ = bytes_.size();
    return {start, bytes_.end()};
  }

  size_t remaining() const { return bytes_.size() - at_; }

 private:
  const std::vector<char>& bytes_;
  size_t at_ = 0;
};

Engine& Commands::ready() {
  require(engine_ != nullptr, "not configured");
  return *engine_;
}

std::shared_ptr<Audio>& Commands::findAudio(uint32_t id) {
  const auto found = audio_.find(id);
  require(found != audio_.end(), "unknown audio");
  return found->second;
}

AudioRef Commands::useAudio(uint32_t id) {
  const auto& audio = findAudio(id);
  audio->isInUse = true;
  return audio;
}

void Commands::run(Type type, const std::vector<char>& payload) {
  Reader reader(payload);
  switch (type) {
    case Type::CONFIGURE: {
      const auto sampleRate = reader.next<double>();
      require(!engine_, "already configured");
      require(sampleRate >= 8000 && sampleRate <= MAX_SAMPLE_RATE, "unsupported sample rate");
      engine_ = std::make_unique<Engine>(sampleRate);
      return;
    }
    case Type::ADD_AUDIO: {
      const auto id = reader.next<uint32_t>();
      const auto sides = reader.next<uint32_t>();
      const auto frames = reader.next<uint32_t>();
      require(sides >= 1 && sides <= MAX_SIDES, "unsupported number of channels");
      require(frames >= 1 && frames <= MAX_AUDIO_FRAMES, "unsupported length");
      auto audio = std::make_shared<Audio>();
      audio->sides.assign(sides, std::vector<float>(frames));
      audio_[id] = std::move(audio);
      return;
    }
    case Type::WRITE_AUDIO: {
      auto& audio = *findAudio(reader.next<uint32_t>());
      const auto side = reader.next<uint32_t>();
      const auto offset = reader.next<uint32_t>();
      const size_t frames = reader.remaining() / sizeof(float);
      require(!audio.isInUse, "audio is in use");
      require(side < audio.sides.size(), "no such channel");
      auto& samples = audio.sides[side];
      require(offset <= samples.size() && frames <= samples.size() - offset, "audio too long");
      reader.copy(samples.data() + offset, frames * sizeof(float));
      return;
    }
    case Type::REMOVE_AUDIO:
      audio_.erase(reader.next<uint32_t>());
      return;
    case Type::SET_SCORE:
      setScore(reader);
      return;
    case Type::PLAY: {
      Play play;
      play.id = reader.next<uint32_t>();
      play.from = std::max(0.0, reader.next<double>());
      play.countIn = std::max(0.0, reader.next<double>());
      play.countInClicks.resize(reader.count(12));
      for (auto& click : play.countInClicks) {
        click.at = reader.next<double>();
        click.isAccent = reader.next<uint32_t>() != 0;
      }
      ready().play(std::move(play));
      return;
    }
    case Type::STOP:
      ready().stop();
      return;
    case Type::ADD_PLUGIN:
      addPlugin(reader);
      return;
    case Type::OPEN_PLUGIN:
      openPlugin(reader);
      return;
    case Type::ADD_SYNTH:
      addSynth(reader);
      return;
    case Type::ADD_SAMPLER: {
      auto sampler = std::make_unique<Sampler>(ready().sampleRate());
      auto* known = sampler.get();
      instruments_[reader.next<uint32_t>()] = {std::make_shared<Instrument>(std::move(sampler)), nullptr, known};
      return;
    }
    case Type::ADD_SAMPLE:
      addSample(reader);
      return;
    case Type::REMOVE_INSTRUMENT:
      instruments_.erase(reader.next<uint32_t>());
      return;
    case Type::NOTE_ON:
    case Type::NOTE_OFF: {
      const auto& instrument = findInstrument(reader.next<uint32_t>()).instrument;
      const int pitch = reader.pitch();
      const bool isOn = type == Type::NOTE_ON;
      const float velocity = isOn ? reader.velocity() : 0;
      if (instrument) instrument->playByHand(isOn, pitch, velocity);
      return;
    }
    case Type::START_OFFLINE:
      require(isOffline_, "only for an engine that runs offline");
      ready().startOffline();
      return;
    case Type::LIST_SETTINGS: {
      const auto id = reader.next<uint32_t>();
      reports_.push_back({.id = id, .settings = findPlugin(id).settings()});
      return;
    }
    case Type::READ_SETTINGS:
      readSettings(reader);
      return;
    case Type::CHANGE_SETTING:
      changeSetting(reader);
      return;
    case Type::READ_SPECTRUM:
      wantedSpectra_.insert(reader.next<uint32_t>());
      return;
    case Type::SAVE_PLUGIN: {
      const auto id = reader.next<uint32_t>();
      if (isOffline_) letPluginsCatchUp();
      reports_.push_back({.id = id, .state = findPlugin(id).state()});
      return;
    }
    case Type::RENDER:
    case Type::SET_OUTPUT:
    case Type::SET_INPUT:
      break;
  }
  throw std::runtime_error("unknown message");
}

/// A plugin that fails is reported instead of ending the engine, so the rest of the song plays on.
void Commands::addPlugin(Reader& reader) {
  const double sampleRate = ready().sampleRate();
  const auto id = reader.next<uint32_t>();
  const bool isEffect = reader.next<uint32_t>() != 0;
  const auto path = reader.text();
  const auto classId = reader.text();
  auto& loaded = instruments_[id] = {};
  try {
    const PluginChoice choice{path, classId, isEffect ? PluginKind::EFFECT : PluginKind::INSTRUMENT};
    auto plugin = loadPlugin(choice, sampleRate, isOffline_, reader.rest());
    loaded.plugin = plugin.get();
    if (isEffect) loaded.effect = std::make_shared<PluginEffect>(std::move(plugin));
    else loaded.instrument = std::make_shared<Instrument>(std::move(plugin));
    if (loaded.plugin->hasSidechain()) reports_.push_back({.id = id, .hasSidechain = true});
  } catch (const std::exception& error) {
    reports_.push_back({.id = id, .problem = error.what(), .isLoaded = false});
  }
}

void Commands::openPlugin(Reader& reader) {
  const auto id = reader.next<uint32_t>();
  const auto title = reader.text();
  auto* plugin = findInstrument(id).plugin;
  if (!plugin) return;
  try {
    plugin->openWindow(title);
  } catch (const std::exception& error) {
    reports_.push_back({.id = id, .problem = error.what()});
  }
}

void Commands::readSettings(Reader& reader) {
  const auto id = reader.next<uint32_t>();
  auto& plugin = findPlugin(id);
  const auto from = reader.next<double>();
  const auto to = reader.next<double>();
  require(from >= 0 && from <= to && to <= 1, "bad range");
  const auto steps = reader.next<uint32_t>();
  require(steps >= 1 && steps <= MAX_SETTING_STEPS, "bad number of steps");
  std::vector<std::vector<std::string>> texts(reader.count(4));
  for (auto& setting : texts) {
    const auto settingId = reader.next<uint32_t>();
    for (uint32_t step = 0; step <= steps; step += 1) {
      setting.push_back(plugin.settingText(settingId, std::lerp(from, to, double(step) / steps)));
    }
  }
  reports_.push_back({.id = id, .texts = std::move(texts)});
}

void Commands::changeSetting(Reader& reader) {
  auto& plugin = findPlugin(reader.next<uint32_t>());
  const auto settingId = reader.next<uint32_t>();
  const auto value = reader.next<double>();
  require(value >= 0 && value <= 1, "bad value");
  plugin.changeSetting(settingId, value);
}

void Commands::addSynth(Reader& reader) {
  const double sampleRate = ready().sampleRate();
  const auto id = reader.next<uint32_t>();
  instruments_[id] = {std::make_shared<Instrument>(createSynth(reader.patch(), sampleRate))};
}

void Commands::addSample(Reader& reader) {
  auto* sampler = findInstrument(reader.next<uint32_t>()).sampler;
  require(sampler, "not a sampler");
  Sample sample;
  sample.pitch = reader.pitch();
  sample.minVelocity = reader.next<float>();
  sample.maxVelocity = reader.next<float>();
  sample.audio = useAudio(reader.next<uint32_t>());
  sample.rate = reader.next<double>();
  require(sample.rate > 0, "bad speed");
  sample.level = reader.next<float>();
  sample.releaseSeconds = reader.next<float>();
  sample.chokeGroup = reader.next<uint32_t>();
  sampler->add(std::move(sample));
}

Commands::LoadedInstrument& Commands::findInstrument(uint32_t id) {
  const auto found = instruments_.find(id);
  require(found != instruments_.end(), "unknown instrument");
  return found->second;
}

Plugin& Commands::findPlugin(uint32_t id) {
  auto* plugin = findInstrument(id).plugin;
  require(plugin, "not a plugin");
  return *plugin;
}

std::vector<PluginReport> Commands::takePluginReports() {
  for (const auto& [id, loaded] : instruments_) {
    if (!loaded.plugin) continue;
    if (loaded.plugin->takeStart()) reports_.push_back({.id = id, .isChanging = true});
    if (loaded.plugin->takeChange()) {
      reports_.push_back({.id = id, .state = loaded.plugin->state(), .knobs = loaded.plugin->takeKnobs()});
    }
    if (const auto latency = loaded.plugin->takeLatency()) {
      reports_.push_back({.id = id, .latencySeconds = latency});
    }
    if (const auto tail = loaded.plugin->takeTail()) reports_.push_back({.id = id, .tailSeconds = tail});
  }
  return std::exchange(reports_, {});
}

bool Commands::hasPluginWindow() const {
  return std::any_of(instruments_.begin(), instruments_.end(), [](const auto& entry) {
    return entry.second.plugin && entry.second.plugin->hasWindow();
  });
}

std::vector<SpectrumReport> Commands::takeSpectra() {
  std::vector<SpectrumReport> reports;
  for (const auto id : std::exchange(wantedSpectra_, {})) {
    const auto spectrum = spectra_[id].lock();
    reports.push_back({id, spectrum ? spectrum->read() : std::vector<char>()});
  }
  return reports;
}

Devices Commands::readDevices(Reader& reader) {
  Devices devices(reader.count(12));
  for (auto& device : devices) {
    device.id = reader.next<uint32_t>();
    device.type = reader.next<int32_t>();
    require(device.type >= 0 && device.type < DEVICE_TYPE_COUNT, "unknown device");
    device.sidechain = reader.next<int32_t>();
    const auto ahead = reader.next<double>();
    require(std::fabs(ahead) <= MAX_WAIT_FRAMES, "bad wait");
    device.sidechainAhead = std::llround(ahead);
    if (device.type == PLUGIN) {
      const auto& loaded = findInstrument(reader.next<uint32_t>());
      device.plugin = loaded.effect;
      device.lateFrames = static_cast<long long>(reader.wait());
      device.knobs = reader.knobs();
      if (device.plugin && device.sidechain >= 0) loaded.plugin->startSidechain();
      continue;
    }
    if (device.type == RECIPE) {
      device.program.resize(reader.count(sizeof(float)));
      reader.copy(device.program.data(), device.program.size() * sizeof(float));
      require(isPlayableRecipe(device.program, ready().sampleRate()), "bad recipe");
    }
    const auto settings = reader.count(8);
    require(settings <= MAX_DEVICE_SETTINGS, "too many settings");
    for (uint32_t index = 0; index < settings; index += 1) device.settings[index] = reader.setting();
    if (device.type != EQ) continue;
    auto& known = spectra_[device.id];
    device.spectrum = known.lock();
    if (!device.spectrum) known = device.spectrum = std::make_shared<Spectrum>();
  }
  return devices;
}

std::vector<Bus> Commands::readBuses(Reader& reader, size_t effectCount) {
  std::vector<Bus> buses(reader.count(24));
  for (auto& bus : buses) {
    bus.gain = reader.setting();
    bus.devices = readDevices(reader);
    bus.holdBack = reader.wait();
    bus.sends = reader.sends(effectCount);
  }
  return buses;
}

void Commands::setScore(Reader& reader) {
  auto& engine = ready();
  auto score = std::make_shared<Score>();
  score->revision = reader.next<uint32_t>();
  score->framesPerBeat = reader.next<double>();
  require(score->framesPerBeat > 0, "bad tempo");
  score->end = reader.next<double>();
  const bool hasCycle = reader.next<uint32_t>() != 0;
  const auto cycleStart = reader.next<double>();
  const auto cycleEnd = reader.next<double>();
  if (hasCycle) {
    require(cycleStart >= 0 && cycleEnd - cycleStart >= 1, "bad cycle");
    score->cycle = Cycle{cycleStart, cycleEnd};
  }
  score->masterGain = reader.setting();
  score->isMetronomeOn = reader.next<uint32_t>() != 0;
  score->pulseSound = useAudio(reader.next<uint32_t>());
  score->accentSound = useAudio(reader.next<uint32_t>());

  score->masterDevices = readDevices(reader);
  score->latency = reader.wait();
  score->effects = readBuses(reader, 0);
  score->groups = readBuses(reader, score->effects.size());
  const auto groupCount = static_cast<int>(score->groups.size());

  score->tracks.resize(reader.count(44));
  for (auto& track : score->tracks) {
    track.gain = reader.setting();
    track.pan = reader.setting(-1, 1);
    track.group = reader.next<int32_t>();
    require(track.group >= -1 && track.group < groupCount, "no such group");
    // Zero for none.
    if (const auto id = reader.next<uint32_t>()) track.instrument = findInstrument(id).instrument;
    track.knobs = reader.knobs();
    track.devices = readDevices(reader);
    track.holdBack = reader.wait();
    track.sends = reader.sends(score->effects.size());
  }

  const auto markSidechains = [&](const Devices& devices) {
    for (const auto& device : devices) {
      if (device.sidechain < 0) continue;
      require(device.sidechain < static_cast<int>(score->tracks.size()), "no such track");
      score->tracks[static_cast<size_t>(device.sidechain)].isSidechain = true;
    }
  };
  markSidechains(score->masterDevices);
  for (const auto& bus : score->effects) markSidechains(bus.devices);
  for (const auto& bus : score->groups) markSidechains(bus.devices);
  for (const auto& track : score->tracks) markSidechains(track.devices);

  const auto inputTrack = reader.next<int32_t>();
  require(inputTrack >= -1 && inputTrack < static_cast<int>(score->tracks.size()), "no such track");
  if (inputTrack < 0) score->hearsInput = true;
  else score->tracks[static_cast<size_t>(inputTrack)].hearsInput = true;
  score->trackOrder = orderTracks(score->tracks);

  score->clicks.resize(reader.count(12));
  for (auto& click : score->clicks) {
    click.at = reader.next<double>();
    click.isAccent = reader.next<uint32_t>() != 0;
  }

  for (size_t left = reader.count(44); left > 0; left -= 1) {
    const auto track = reader.next<int32_t>();
    require(track >= 0 && track < static_cast<int>(score->tracks.size()), "no such track");
    auto& region = score->tracks[static_cast<size_t>(track)].regions.emplace_back();
    region.audio = useAudio(reader.next<uint32_t>());
    region.start = reader.next<double>();
    region.length = reader.next<double>();
    region.offset = reader.next<double>();
    require(region.start >= 0 && region.length >= 0 && region.offset >= 0, "bad clip");
    region.isReversed = reader.next<uint32_t>() != 0;
    region.initialGain = reader.next<float>();
    region.points.resize(reader.count(12));
    double previous = 0;
    for (auto& point : region.points) {
      point.at = reader.next<double>();
      point.gain = reader.next<float>();
      require(point.at >= previous, "fades out of order");
      previous = point.at;
    }
  }

  for (size_t left = reader.count(28); left > 0; left -= 1) {
    const auto track = reader.next<int32_t>();
    require(track >= 0 && track < static_cast<int>(score->tracks.size()), "no such track");
    auto& note = score->tracks[track].notes.emplace_back();
    note.start = reader.next<double>();
    note.end = reader.next<double>();
    require(note.start >= 0 && note.end >= note.start, "bad note");
    note.pitch = reader.pitch();
    note.velocity = reader.velocity();
  }
  engine.setScore(std::move(score));
}

}  // namespace composer
