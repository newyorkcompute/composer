#include "commands.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <cstring>
#include <stdexcept>
#include <string>
#include <utility>

namespace composer {

namespace {
constexpr uint32_t MAX_SIDES = 2;
/// An hour at 192 kHz.
constexpr uint32_t MAX_AUDIO_FRAMES = 192000u * 3600u;
/// Far more than the devices of a song add up to.
constexpr double MAX_WAIT_FRAMES = 192000;

void require(bool isTrue, const char* problem) {
  if (!isTrue) throw std::runtime_error(problem);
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

  Devices devices() {
    Devices devices(count(12));
    for (auto& device : devices) {
      device.id = next<uint32_t>();
      device.type = next<int32_t>();
      require(device.type >= 0 && device.type < DEVICE_TYPE_COUNT, "unknown device");
      const auto settings = count(8);
      require(settings <= MAX_DEVICE_SETTINGS, "too many settings");
      for (uint32_t index = 0; index < settings; index += 1) device.settings[index] = setting();
    }
    return devices;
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

  std::vector<Bus> buses(size_t effectCount) {
    std::vector<Bus> buses(count(20));
    for (auto& bus : buses) {
      bus.gain = next<float>();
      bus.devices = devices();
      bus.holdBack = wait();
      bus.sends = sends(effectCount);
    }
    return buses;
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
      require(sampleRate >= 8000 && sampleRate <= 384000, "unsupported sample rate");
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
    case Type::REMOVE_PLUGIN:
      plugins_.erase(reader.next<uint32_t>());
      return;
    case Type::OPEN_PLUGIN:
      openPlugin(reader);
      return;
    case Type::RENDER:
      break;
  }
  throw std::runtime_error("unknown message");
}

/// A plugin that fails is reported instead of ending the engine, so the rest of the song plays on.
void Commands::addPlugin(Reader& reader) {
  const double sampleRate = ready().sampleRate();
  const auto id = reader.next<uint32_t>();
  const auto path = reader.text();
  auto& instrument = plugins_[id];
  try {
    instrument = std::make_shared<Instrument>(loadPlugin(path, sampleRate, reader.rest()));
  } catch (const std::exception& error) {
    instrument = nullptr;
    reports_.push_back({id, error.what(), false, {}});
  }
}

void Commands::openPlugin(Reader& reader) {
  const auto id = reader.next<uint32_t>();
  const auto title = reader.text();
  const auto instrument = findPlugin(id);
  if (!instrument) return;
  try {
    instrument->plugin().openWindow(title);
  } catch (const std::exception& error) {
    reports_.push_back({id, error.what(), true, {}});
  }
}

std::shared_ptr<Instrument> Commands::findPlugin(uint32_t id) {
  const auto found = plugins_.find(id);
  require(found != plugins_.end(), "unknown plugin");
  return found->second;
}

std::vector<PluginReport> Commands::takePluginReports() {
  for (const auto& [id, instrument] : plugins_) {
    if (instrument && instrument->plugin().takeChange()) {
      reports_.push_back({id, "", true, instrument->plugin().state()});
    }
  }
  return std::exchange(reports_, {});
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
  score->masterGain = reader.next<float>();
  score->isMetronomeOn = reader.next<uint32_t>() != 0;
  score->pulseSound = useAudio(reader.next<uint32_t>());
  score->accentSound = useAudio(reader.next<uint32_t>());

  score->masterDevices = reader.devices();
  score->latency = reader.wait();
  score->effects = reader.buses(0);
  score->groups = reader.buses(score->effects.size());
  const auto groupCount = static_cast<int>(score->groups.size());

  score->tracks.resize(reader.count(40));
  for (auto& track : score->tracks) {
    track.gain = reader.setting();
    track.pan = reader.setting(-1, 1);
    track.group = reader.next<int32_t>();
    require(track.group >= -1 && track.group < groupCount, "no such group");
    // Zero for none.
    if (const auto plugin = reader.next<uint32_t>()) track.instrument = findPlugin(plugin);
    track.devices = reader.devices();
    track.holdBack = reader.wait();
    track.sends = reader.sends(score->effects.size());
  }

  score->clicks.resize(reader.count(12));
  for (auto& click : score->clicks) {
    click.at = reader.next<double>();
    click.isAccent = reader.next<uint32_t>() != 0;
  }

  score->regions.resize(reader.count(44));
  for (auto& region : score->regions) {
    region.track = reader.next<int32_t>();
    require(region.track >= 0 && region.track < static_cast<int>(score->tracks.size()), "no such track");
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
    note.pitch = reader.next<int32_t>();
    require(note.pitch >= 0 && note.pitch < 128, "no such pitch");
    note.velocity = std::clamp(reader.next<float>(), 0.f, 1.f);
  }
  engine.setScore(std::move(score));
}

}  // namespace composer
