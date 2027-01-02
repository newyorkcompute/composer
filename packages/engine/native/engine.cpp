#include "engine.h"

#include <algorithm>
#include <cmath>
#include <utility>

#include "hold-back.h"

namespace composer {

namespace {

/// Short enough to keep an attack sharp, long enough to hide a cut. Same as the app's.
constexpr double CUT_FADE_SECONDS = 0.003;

struct PanGains {
  float leftToLeft, rightToLeft, leftToRight, rightToRight;
};

/// The browser's stereo panner with its extra loudness taken back, as in TrackPanner.
PanGains panGains(float pan) {
  const double quarter = std::acos(-1.0) / 2;
  const double level = 0.5 / std::cos(quarter / 2 * (1 - std::fabs(pan)));
  const double turn = (pan <= 0 ? pan + 1 : pan) * quarter;
  const float kept = static_cast<float>(level);
  const float cosine = static_cast<float>(std::cos(turn) * level);
  const float sine = static_cast<float>(std::sin(turn) * level);
  return pan <= 0 ? PanGains{kept, cosine, 0, sine} : PanGains{cosine, 0, sine, kept};
}

void raise(std::atomic<float>& peak, float level) {
  float known = peak.load(std::memory_order_relaxed);
  while (level > known && !peak.compare_exchange_weak(known, level, std::memory_order_relaxed)) {
  }
}

/// Room for one block of both sides.
struct Sound {
  std::vector<float> sides[2] = {
      std::vector<float>(MAX_BLOCK_FRAMES),
      std::vector<float>(MAX_BLOCK_FRAMES),
  };
  void clear(int frames) {
    for (auto& side : sides) std::fill_n(side.begin(), frames, 0.f);
  }
};

/// Whether a track sounds the same up to its fader in two versions of a song that agree on time.
/// Its instrument plays only once for both anyway. Curves may stand still in one of the two, and a
/// plugin has to know which version it plays for. What a device listens to can differ too.
bool soundsTheSame(const Track& one, const Track& other) {
  const auto canShare = [](const Device& device) {
    return device.type != PLUGIN && device.sidechain < 0 && std::all_of(
        std::begin(device.settings), std::end(device.settings),
        [](const Setting& setting) { return setting.points.empty(); });
  };
  return one.instrument == other.instrument && one.hearsInput == other.hearsInput &&
         one.needsRegions() == other.needsRegions() && one.devices == other.devices && one.regions == other.regions &&
         std::all_of(one.devices.begin(), one.devices.end(), canShare);
}

}  // namespace

/// What a track plays, through its devices, before its fader. Two versions of the song share it
/// where it is the same, so that an edit costs no more than what it changes.
struct Engine::Source {
  std::shared_ptr<DeviceRack::Row> devices;
  Sound sound;
  /// The block that `sound` holds.
  long long renderedClock = -1;
};

/// A score being played from somewhere. The audio thread owns it once it is taken on.
struct Engine::Plan final : Timeline {
  enum class Action { CONTINUE, PLAY, STOP };

  Action action;
  std::shared_ptr<const Score> score;
  std::shared_ptr<Meters> meters;
  Play play;

  bool isPlaying = false;
  /// Stays true when the song ends, so that volumes and knobs stay where their curves left them.
  bool hasStarted = false;
  /// Until its first block.
  bool isNew = true;
  /// Whether what still sounds from before has to go, because playback stops or jumps.
  bool cutsNotes = false;
  /// Playback began at this song frame, at this time on the engine's clock.
  double startFrame = 0;
  double startTime = 0;

  Sound track;
  /// By track.
  std::vector<std::shared_ptr<Source>> sources;
  std::vector<Sound> groups;
  std::vector<Sound> effects;
  Sound send;
  Sound mix;

  // Channels are the tracks, then the groups, then the shared effects.
  /// By channel. The last row is for the whole mix.
  DeviceRack devices;
  std::vector<HoldBack> holdBacks;
  /// For each send of each channel.
  std::vector<std::vector<HoldBack>> sendHoldBacks;

  /// `shared` has the sources that the plan before has too, by track, and null for the others.
  Plan(
      Action action, std::shared_ptr<const Score> song, std::shared_ptr<Meters> levels, double sampleRate,
      std::vector<std::shared_ptr<Source>> shared = {})
      : action(action),
        score(std::move(song)),
        meters(std::move(levels)),
        sources(std::move(shared)),
        groups(score->groups.size()),
        effects(score->effects.size()),
        devices(sampleRate, score->framesPerBeat) {
    const auto addChannel = [this](const auto& channel) {
      holdBacks.emplace_back(channel.holdBack);
      auto& waits = sendHoldBacks.emplace_back();
      for (const auto& send : channel.sends) waits.emplace_back(send.holdBack);
    };
    sources.resize(score->tracks.size());
    for (size_t index = 0; index < sources.size(); index += 1) {
      auto& source = sources[index];
      if (source) {
        devices.addRow(source->devices);
      } else {
        devices.addRow(score->tracks[index].devices);
        source = std::make_shared<Source>(Source{devices.lastRow(), {}});
      }
      addChannel(score->tracks[index]);
    }
    for (const auto* buses : {&score->groups, &score->effects}) {
      for (const auto& bus : *buses) {
        devices.addRow(bus.devices);
        addChannel(bus);
      }
    }
    devices.addRow(score->masterDevices);
  }

  /// Where a pass through the song ends: the cycle's end, or else the song's.
  double passEnd() const {
    return std::max(startFrame, score->cycle ? score->cycle->end : score->end);
  }

  /// Song frame at a time on the engine's clock.
  double frameAt(double time) const {
    const double frame = startFrame + std::max(0.0, time - startTime);
    if (!score->cycle || frame < passEnd()) return frame;
    const auto [start, end] = *score->cycle;
    return start + std::fmod(frame - end, end - start);
  }

  void start(double frame, double time) {
    const auto& cycle = score->cycle;
    const bool isOutside = cycle && (frame < cycle->start || frame >= cycle->end);
    startFrame = isOutside ? cycle->start : frame;
    startTime = time;
    isPlaying = true;
    hasStarted = true;
  }

  /// Play on from where `other` is, which may be in another tempo or cycle.
  void continueFrom(Plan& other, long long clock, double lead) {
    // Nothing may be freed on the audio thread, so the two swap their clicks.
    play.countIn = other.play.countIn;
    std::swap(play.countInClicks, other.play.countInClicks);

    const double toNewTempo = score->framesPerBeat / other.score->framesPerBeat;
    if (clock < other.startTime) {
      start(other.startFrame * toNewTempo, other.startTime);
      return;
    }
    if (toNewTempo == 1 && score->cycle == other.score->cycle) {
      start(other.startFrame, other.startTime);
      return;
    }
    const double frame = other.frameAt(static_cast<double>(clock)) * toNewTempo;
    start(frame, static_cast<double>(clock));
    // After a jump the first beat waits, so that it is heard in full.
    if (std::fabs(startFrame - frame) > 0.5) startTime += lead;
  }

  Parts partsAt(long long clock, int frames) const override;
  const float* soundOf(int track, int side) const override {
    return sources[static_cast<size_t>(track)]->sound.sides[side].data();
  }
  /// `live` is the microphone's part of this block.
  void render(long long clock, int frames, double sampleRate, const std::vector<float>* live);
  /// Let the instruments that `playNotes` of a newer version has not reached end their notes.
  void endNotes(long long clock, int frames, double sampleRate);
  /// Let the instruments play this block. Has to come before `render`.
  void playNotes(long long clock, int frames, double sampleRate);

 private:
  struct Pass {
    /// Song frames, and the time the first one plays.
    double start, end, time;
  };
  /// Passes overlap by the fades at their ends, so a few can sound in one block.
  struct Passes {
    Pass items[4];
    int count = 0;
    const Pass* begin() const { return items; }
    const Pass* end() const { return items + count; }
  };

  static bool startsIn(const Note& note, const Pass& pass) {
    return note.start >= pass.start - 0.5 && note.start < pass.end - 0.5;
  }

  /// The ones that play in this block, or up to `margin` frames before or after it.
  Passes passesAt(long long clock, int frames, long long margin) const;
  /// End the notes this version doesn't hold at `clock`. After an edit, a stop or a jump, nothing
  /// else would.
  void endOldNotes(const Track& track, long long clock) const;

  void runDevices(size_t row, Sound& sound, const Parts& parts) {
    devices.process(row, sound.sides[0].data(), sound.sides[1].data(), parts, *this);
  }
  /// Play a track up to its fader, unless another version of the song just has.
  void playSource(
      size_t index, const Parts& parts, const Passes& passes, long long cutFade, const std::vector<float>* live);
  static void add(const std::vector<float>* from, Sound& to, int frames);
  static void addRegion(
      Sound& sound, const Region& region, const Pass& pass, long long clock, int frames, long long cutFade);
  void addClick(const Click& click, double time, long long clock, int frames);
  void panTrack(size_t index, const Parts& parts);
  /// The fader of a group, a shared effect or the whole mix.
  static void turnFader(const Setting& gain, Sound& sound, const Parts& parts);
  /// The devices and the fader of a group or a shared effect, and on to the whole mix.
  void mixBus(size_t channel, const Bus& bus, Sound& sound, const Parts& parts, int frames);
  /// Keep the loudest sample for the next report.
  void measure(size_t channel, const Sound& sound, int frames);
  /// Play what leaves the fader of a channel into the shared effects, and into `target`.
  void passOn(size_t channel, const std::vector<Send>& sends, Sound& sound, Sound& target, int frames);
};

Engine::Plan::Passes Engine::Plan::passesAt(long long clock, int frames, long long margin) const {
  Passes passes;
  if (!isPlaying) return passes;
  const auto add = [&](Pass pass) {
    const double endTime = pass.time + pass.end - pass.start;
    if (pass.time - margin >= clock + frames || endTime + margin <= clock) return;
    if (passes.count < 4) passes.items[passes.count++] = pass;
  };
  const double firstEndTime = startTime + passEnd() - startFrame;
  add({startFrame, passEnd(), startTime});
  if (score->cycle) {
    const auto [start, end] = *score->cycle;
    // Each pass is placed from the first one, so rounding never adds up over many passes.
    const double length = end - start;
    const double now = std::max(0.0, std::floor((clock - firstEndTime) / length) - 1);
    for (int next = 0; next < 4; next += 1) {
      add({start, end, firstEndTime + (now + next) * length});
    }
  }
  return passes;
}

void Engine::Plan::endOldNotes(const Track& track, long long clock) const {
  const auto now = static_cast<double>(clock);
  const bool hasBegun = isPlaying && now >= startTime;
  const double frame = frameAt(now);
  for (int pitch = 0; pitch < 128; pitch += 1) {
    const int held = track.instrument->held(pitch);
    if (held == 0) continue;
    const auto sounds = [&](const Note& note) {
      return note.pitch == pitch && note.start <= frame && frame < note.end;
    };
    const auto wanted = hasBegun ? std::count_if(track.notes.begin(), track.notes.end(), sounds) : 0;
    for (auto left = wanted; left < held; left += 1) track.instrument->plan({0, false, pitch, 0});
  }
}

void Engine::Plan::playNotes(long long clock, int frames, double sampleRate) {
  // A note that ends with a pass may end on the frame after it.
  const auto passes = passesAt(clock, frames, 2);
  const auto parts = partsAt(clock, frames);
  const double frame = isPlaying ? frameAt(static_cast<double>(clock)) : startFrame;
  const double beat = frame / score->framesPerBeat;
  const double tempo = 60 * sampleRate / score->framesPerBeat;

  for (const auto& track : score->tracks) {
    if (!track.instrument || track.instrument->hasRendered(clock)) continue;
    if (isNew) {
      if (cutsNotes) {
        track.instrument->endNotesByHand();
        track.instrument->silence();
      }
      endOldNotes(track, clock);
    }
    const auto plan = [&](long long offset, bool isOn, const Note& note) {
      if (offset < 0 || offset >= frames) return;
      track.instrument->plan({static_cast<int>(offset), isOn, note.pitch, note.velocity});
    };
    for (const auto& pass : passes) {
      const auto startsHere = [&pass](const Note& note) {
        return note.start >= pass.start - 0.5 && note.start < pass.end - 0.5;
      };
      for (const auto& note : track.notes) {
        if (!startsHere(note)) continue;
        const double noteEnd = std::min(note.end, pass.end);
        const auto start = std::llround(pass.time + note.start - pass.start) - clock;
        const auto end = std::max(start + 1, std::llround(pass.time + noteEnd - pass.start) - clock);
        plan(start, true, note);
        if (end < 0 || end >= frames) continue;
        // Where two notes of one pitch overlap but can't sound together, the last end counts.
        const auto outlasts = [&](const Note& other) {
          return other.pitch == note.pitch && startsHere(other) && other.start < noteEnd &&
                 std::min(other.end, pass.end) > noteEnd;
        };
        if (track.instrument->overlapsNotes() || std::none_of(track.notes.begin(), track.notes.end(), outlasts)) {
          plan(end, false, note);
        }
      }
    }
    track.instrument->render(parts, track.knobs, isPlaying, beat, tempo);
  }
}

void Engine::Plan::endNotes(long long clock, int frames, double sampleRate) {
  const auto parts = partsAt(clock, frames);
  for (const auto& track : score->tracks) {
    const auto& instrument = track.instrument;
    if (!instrument || instrument->hasRendered(clock)) continue;
    for (int pitch = 0; pitch < 128; pitch += 1) {
      for (int left = instrument->held(pitch); left > 0; left -= 1) instrument->plan({0, false, pitch, 0});
    }
    instrument->endNotesByHand();
    instrument->render(parts, {}, false, 0, 60 * sampleRate / score->framesPerBeat);
  }
}

void Engine::Plan::add(const std::vector<float>* from, Sound& to, int frames) {
  for (int side = 0; side < 2; side += 1) {
    for (int frame = 0; frame < frames; frame += 1) to.sides[side][frame] += from[side][frame];
  }
}

void Engine::Plan::playSource(
    size_t index, const Parts& parts, const Passes& passes, long long cutFade, const std::vector<float>* live) {
  auto& source = *sources[index];
  if (source.renderedClock == parts.clock) return;
  source.renderedClock = parts.clock;
  const auto& from = score->tracks[index];
  const int frames = parts.frames();
  auto& sound = source.sound;
  sound.clear(frames);
  if (from.needsRegions()) {
    for (const auto& region : from.regions) {
      for (const auto& pass : passes) addRegion(sound, region, pass, parts.clock, frames, cutFade);
    }
  }
  // Also when stopped, so that the last notes can ring out.
  if (from.instrument) {
    for (int side = 0; side < 2; side += 1) {
      const float* notes = from.instrument->side(side);
      for (int frame = 0; frame < frames; frame += 1) sound.sides[side][frame] += notes[frame];
    }
  }
  if (from.hearsInput) add(live, sound, frames);
  runDevices(index, sound, parts);
}

void Engine::Plan::render(long long clock, int frames, double sampleRate, const std::vector<float>* live) {
  mix.clear(frames);
  for (auto& group : groups) group.clear(frames);
  for (auto& effect : effects) effect.clear(frames);
  const long long cutFade = std::llround(CUT_FADE_SECONDS * sampleRate);
  const auto passes = passesAt(clock, frames, cutFade);
  const auto parts = partsAt(clock, frames);

  for (const size_t index : score->trackOrder) {
    playSource(index, parts, passes, cutFade, live);
    for (int side = 0; side < 2; side += 1) {
      std::copy_n(sources[index]->sound.sides[side].begin(), frames, track.sides[side].begin());
    }
    panTrack(index, parts);
    const int group = score->tracks[index].group;
    Sound& target = group < 0 ? mix : groups[static_cast<size_t>(group)];
    passOn(index, score->tracks[index].sends, track, target, frames);
  }
  // Groups play into the effects, so they come first.
  size_t channel = score->tracks.size();
  for (size_t group = 0; group < groups.size(); group += 1) {
    mixBus(channel++, score->groups[group], groups[group], parts, frames);
  }
  for (size_t effect = 0; effect < effects.size(); effect += 1) {
    mixBus(channel++, score->effects[effect], effects[effect], parts, frames);
  }
  if (score->hearsInput) add(live, mix, frames);
  runDevices(channel, mix, parts);
  isNew = false;

  turnFader(score->masterGain, mix, parts);
  measure(channel, mix, frames);
  if (!isPlaying) return;
  const long long clickClock = clock - static_cast<long long>(score->latency);
  for (const auto& click : play.countInClicks) {
    addClick(click, startTime - play.countIn + click.at, clickClock, frames);
  }
  if (score->isMetronomeOn) {
    const auto clickPasses = passesAt(clickClock, frames, cutFade);
    for (const auto& click : score->clicks) {
      for (const auto& pass : clickPasses) {
        if (click.at < pass.start - 0.5 || click.at >= pass.end - 0.5) continue;
        addClick(click, pass.time + click.at - pass.start, clickClock, frames);
      }
    }
  }
}

Parts Engine::Plan::partsAt(long long clock, int frames) const {
  Parts parts;
  parts.clock = clock;
  const auto now = static_cast<double>(clock);
  Part part{0, frames, {hasStarted ? frameAt(now) : 0, isPlaying && now >= startTime, hasStarted}, {}};
  if (isNew && isPlaying && now < startTime) part.movesTo = startFrame + now - startTime;
  for (const auto& pass : passesAt(clock, frames, 0)) {
    const auto begins = std::llround(pass.time) - clock;
    if (begins < part.offset || begins >= frames) continue;
    const int offset = static_cast<int>(begins);
    part.frames = offset - part.offset;
    if (part.frames > 0) parts.items[parts.count++] = part;
    part = {offset, frames - offset, {pass.start, true, true}, pass.start};
  }
  parts.items[parts.count++] = part;
  return parts;
}

/// The same cuts, fades and rounding as startPlaybackSource in the app: slices that touch
/// crossfade into the uncut audio, and everything lands on whole samples.
void Engine::Plan::addRegion(
    Sound& sound, const Region& region, const Pass& pass, long long clock, int frames, long long cutFade) {
  const double from = std::max(region.start, pass.start);
  const double until = std::min(region.start + region.length, pass.end);
  if (until <= from) return;

  const long long clipStart = std::llround(pass.time + from - pass.start);
  const long long clipEnd = std::llround(pass.time + until - pass.start);
  const long long clipOffset = std::llround(region.offset + from - region.start);
  const long long available = region.audio->frames();
  const bool endsInCut = clipOffset + clipEnd - clipStart < available - 2;

  const long long fadeIn = std::min(cutFade, clipOffset);
  const long long fadeOut = endsInCut ? cutFade : 0;
  const long long start = region.isReversed ? clipStart : clipStart - fadeIn;
  const long long end = std::min(
      region.isReversed ? clipEnd + fadeOut : clipEnd, clipStart - clipOffset + available);

  const long long first = std::max(clock, start);
  const long long last = std::min(clock + frames, end);
  if (first >= last) return;

  const auto& left = region.audio->sides.front();
  const auto& right = region.audio->sides.back();
  const double intoRegion = from - region.start;
  const auto& points = region.points;
  size_t next = 0;
  for (long long time = first; time < last; time += 1) {
    const double at = std::max(0.0, intoRegion + static_cast<double>(time - clipStart));
    while (next < points.size() && points[next].at <= at) next += 1;
    const double lineStart = next == 0 ? 0 : points[next - 1].at;
    double gain = next == 0 ? region.initialGain : points[next - 1].gain;
    if (next < points.size()) {
      gain += (points[next].gain - gain) * (at - lineStart) / (points[next].at - lineStart);
    }
    if (time < start + fadeIn) gain *= static_cast<double>(time - start) / fadeIn;
    if (time >= end - fadeOut) gain *= static_cast<double>(end - time) / fadeOut;

    const auto source = static_cast<size_t>(clipOffset + time - clipStart);
    sound.sides[0][time - clock] += static_cast<float>(left[source] * gain);
    sound.sides[1][time - clock] += static_cast<float>(right[source] * gain);
  }
}

void Engine::Plan::addClick(const Click& click, double time, long long clock, int frames) {
  const auto& sound = click.isAccent ? score->accentSound : score->pulseSound;
  if (!sound) return;
  const long long start = std::llround(time);
  const long long first = std::max(clock, start);
  const long long last = std::min(clock + frames, start + sound->frames());
  for (long long now = first; now < last; now += 1) {
    mix.sides[0][now - clock] += sound->sides.front()[now - start];
    mix.sides[1][now - clock] += sound->sides.back()[now - start];
  }
}

void Engine::Plan::panTrack(size_t index, const Parts& parts) {
  const Setting& gain = score->tracks[index].gain;
  const Setting& pan = score->tracks[index].pan;
  for (const auto& [offset, count, place, begins] : parts) {
    const bool gainMoves = gain.movesIn(place, count);
    const bool panMoves = pan.movesIn(place, count);
    float level = gain.at(place);
    PanGains pans = panGains(pan.at(place));
    for (int done = 0; done < count; done += 1) {
      if (gainMoves) level = gain.at(place.after(done));
      if (panMoves) pans = panGains(pan.at(place.after(done)));
      float& left = track.sides[0][offset + done];
      float& right = track.sides[1][offset + done];
      const float l = left;
      const float r = right;
      left = (l * pans.leftToLeft + r * pans.rightToLeft) * level;
      right = (l * pans.leftToRight + r * pans.rightToRight) * level;
    }
  }
}

void Engine::Plan::turnFader(const Setting& gain, Sound& sound, const Parts& parts) {
  for (const auto& [offset, count, place, begins] : parts) {
    const bool moves = gain.movesIn(place, count);
    float level = gain.at(place);
    for (int done = 0; done < count; done += 1) {
      if (moves) level = gain.at(place.after(done));
      for (auto& side : sound.sides) side[offset + done] *= level;
    }
  }
}

void Engine::Plan::mixBus(size_t channel, const Bus& bus, Sound& sound, const Parts& parts, int frames) {
  runDevices(channel, sound, parts);
  turnFader(bus.gain, sound, parts);
  passOn(channel, bus.sends, sound, mix, frames);
}

void Engine::Plan::measure(size_t channel, const Sound& sound, int frames) {
  // Before the first score there is nothing to report.
  if (!meters) return;
  float peaks[2] = {0, 0};
  for (int side = 0; side < 2; side += 1) {
    for (int frame = 0; frame < frames; frame += 1) {
      peaks[side] = std::max(peaks[side], std::fabs(sound.sides[side][frame]));
    }
  }
  raise(meters->channels[channel].left, peaks[0]);
  raise(meters->channels[channel].right, peaks[1]);
}

void Engine::Plan::passOn(
    size_t channel, const std::vector<Send>& sends, Sound& sound, Sound& target, int frames) {
  measure(channel, sound, frames);

  const auto play = [frames](HoldBack& holdBack, Sound& from, Sound& to) {
    holdBack.process(from.sides[0].data(), from.sides[1].data(), frames);
    add(from.sides, to, frames);
  };
  for (size_t index = 0; index < sends.size(); index += 1) {
    for (int side = 0; side < 2; side += 1) {
      for (int frame = 0; frame < frames; frame += 1) {
        send.sides[side][frame] = sound.sides[side][frame] * sends[index].gain;
      }
    }
    play(sendHoldBacks[channel][index], send, effects[static_cast<size_t>(sends[index].effect)]);
  }
  play(holdBacks[channel], sound, target);
}

Engine::Engine(double sampleRate)
    : sampleRate_(sampleRate), limiter_(sampleRate), input_(sampleRate), score_(std::make_shared<Score>()) {
  current_ = new Plan(Plan::Action::STOP, score_, nullptr, sampleRate);
  for (auto* block : {scratch_, live_}) {
    for (int side = 0; side < 2; side += 1) block[side].resize(MAX_BLOCK_FRAMES);
  }
}

Engine::~Engine() {
  for (Plan* plan : {current_, previous_, next_.load(), retired_.load()}) delete plan;
}

std::shared_ptr<Engine::Source> Engine::findSource(const Score& next, const Track& track) const {
  const bool agreesOnTime = next.framesPerBeat == score_->framesPerBeat && next.end == score_->end &&
                            next.cycle == score_->cycle;
  if (!agreesOnTime) return nullptr;
  // Tracks may have come, gone or moved.
  const auto& known = score_->tracks;
  const auto found = std::find_if(
      known.begin(), known.end(), [&](const Track& other) { return soundsTheSame(track, other); });
  return found == known.end() ? nullptr : sources_[static_cast<size_t>(found - known.begin())];
}

void Engine::setScore(std::shared_ptr<const Score> score) {
  std::vector<std::shared_ptr<Source>> shared;
  for (const auto& track : score->tracks) shared.push_back(findSource(*score, track));
  score_ = std::move(score);
  meters_ = std::make_shared<Meters>(Meters{
      score_->revision,
      std::vector<Peaks>(score_->tracks.size() + score_->groups.size() + score_->effects.size() + 1)});
  submit(std::make_unique<Plan>(Plan::Action::CONTINUE, score_, meters_, sampleRate_, std::move(shared)));
}

void Engine::play(Play play) {
  if (!meters_) return;
  auto plan = std::make_unique<Plan>(Plan::Action::PLAY, score_, meters_, sampleRate_);
  plan->play = std::move(play);
  submit(std::move(plan));
}

void Engine::stop() {
  if (!meters_) return;
  submit(std::make_unique<Plan>(Plan::Action::STOP, score_, meters_, sampleRate_));
}

void Engine::submit(std::unique_ptr<Plan> plan) {
  collect();
  sources_ = plan->sources;
  // Replaces a plan that the audio thread has not taken on, but not what it was asked to do.
  const std::unique_ptr<Plan> waiting(next_.exchange(nullptr, std::memory_order_acq_rel));
  if (waiting && plan->action == Plan::Action::CONTINUE) {
    plan->action = waiting->action;
    plan->play = std::move(waiting->play);
  }
  next_.store(plan.release(), std::memory_order_release);
}

void Engine::collect() {
  delete retired_.exchange(nullptr, std::memory_order_acq_rel);
}

void Engine::takeNextPlan() {
  if (previous_) return;
  Plan* next = next_.exchange(nullptr, std::memory_order_acq_rel);
  if (!next) return;

  // Someone may start the song while they hold a key, which then sounds on.
  next->cutsNotes = next->action == Plan::Action::STOP ||
                    (next->action == Plan::Action::PLAY && current_->hasStarted);
  // A start waits for the old sound to fade out, so that its first beat is heard in full.
  const double lead = std::ceil((CHANGE_FADE_SECONDS + CUT_FADE_SECONDS) * sampleRate_);
  if (next->action == Plan::Action::PLAY) {
    next->start(next->play.from, clock_ + lead + next->play.countIn);
  } else if (next->action == Plan::Action::CONTINUE) {
    next->play.id = current_->play.id;
    if (current_->isPlaying) next->continueFrom(*current_, clock_, lead);
  }
  next->devices.continueFrom(current_->devices);
  previous_ = current_;
  current_ = next;
  // What looks ahead or waits in the new version is silent at first, so it runs in before it fades in.
  fadedFrames_ = -static_cast<int>(next->score->latency);
}

void Engine::renderBlock(float* left, float* right, int frames) {
  takeNextPlan();
  input_.read(live_[0].data(), live_[1].data(), frames);
  current_->playNotes(clock_, frames, sampleRate_);
  // What only the old version uses fades out with it.
  if (previous_) previous_->endNotes(clock_, frames, sampleRate_);
  // The first to render a block is the one that devices listen to. That stays the old version for
  // one block more, so that a plugin can tell how the sound it gets from the new one differs.
  const bool isOldFirst = previous_ && current_->isNew;
  if (isOldFirst) previous_->render(clock_, frames, sampleRate_, live_);
  current_->render(clock_, frames, sampleRate_, live_);
  if (previous_ && !isOldFirst) previous_->render(clock_, frames, sampleRate_, live_);
  std::copy_n(current_->mix.sides[0].begin(), frames, left);
  std::copy_n(current_->mix.sides[1].begin(), frames, right);

  if (previous_) {
    const int fadeFrames = static_cast<int>(CHANGE_FADE_SECONDS * sampleRate_);
    for (int frame = 0; frame < frames; frame += 1) {
      const float share = std::clamp(static_cast<float>(fadedFrames_ + frame) / fadeFrames, 0.f, 1.f);
      left[frame] = left[frame] * share + previous_->mix.sides[0][frame] * (1 - share);
      right[frame] = right[frame] * share + previous_->mix.sides[1][frame] * (1 - share);
    }
    fadedFrames_ = std::min(fadeFrames, fadedFrames_ + frames);
    if (fadedFrames_ == fadeFrames) {
      Plan* none = nullptr;
      // While the last one waits to be freed, this one waits too, and so do further changes.
      if (retired_.compare_exchange_strong(none, previous_, std::memory_order_acq_rel)) {
        previous_ = nullptr;
      }
    }
  }
  clock_ += frames;

  const double endTime = current_->startTime + current_->passEnd() - current_->startFrame;
  const double tail = CUT_FADE_SECONDS * sampleRate_ + static_cast<double>(current_->score->latency);
  if (!current_->score->cycle && clock_ >= endTime + tail) current_->isPlaying = false;
  if (isLimited_) limiter_.process(left, right, frames);
}

void Engine::render(float* left, float* right, int frames, double heardAtMs) {
  publish(heardAtMs);
  for (int done = 0; done < frames; done += MAX_BLOCK_FRAMES) {
    renderBlock(left + done, right + done, std::min(MAX_BLOCK_FRAMES, frames - done));
  }
}

double Engine::framesUntilStart() const {
  const double limiterLatency = isLimited_ ? limiter_.latency() : 0;
  return current_->startTime + limiterLatency + static_cast<double>(current_->score->latency) -
         static_cast<double>(clock_);
}

void Engine::skip(long long frames) {
  for (; frames > 0; frames -= MAX_BLOCK_FRAMES) {
    const int count = static_cast<int>(std::min<long long>(MAX_BLOCK_FRAMES, frames));
    renderBlock(scratch_[0].data(), scratch_[1].data(), count);
    collect();
  }
}

void Engine::startOffline() {
  isLimited_ = false;
  Play play;
  play.countIn = sampleRate_;
  this->play(std::move(play));
  skip(1);
  skip(std::llround(framesUntilStart()));
}

/// Describes the plan as it stood before this block, whose first frame is heard at `heardAtMs`.
void Engine::publish(double heardAtMs) {
  positionVersion_.fetch_add(1, std::memory_order_acq_rel);
  positionPlay_.store(current_->play.id, std::memory_order_relaxed);
  positionRevision_.store(current_->score->revision, std::memory_order_relaxed);
  positionIsPlaying_.store(current_->isPlaying, std::memory_order_relaxed);
  positionStartFrame_.store(current_->startFrame, std::memory_order_relaxed);
  positionStartsAtMs_.store(heardAtMs + framesUntilStart() * 1000 / sampleRate_, std::memory_order_relaxed);
  positionVersion_.fetch_add(1, std::memory_order_release);
}

Position Engine::position() const {
  while (true) {
    const unsigned before = positionVersion_.load(std::memory_order_acquire);
    const Position position{
        positionPlay_.load(std::memory_order_relaxed),
        positionRevision_.load(std::memory_order_relaxed),
        positionIsPlaying_.load(std::memory_order_relaxed),
        positionStartFrame_.load(std::memory_order_relaxed),
        positionStartsAtMs_.load(std::memory_order_relaxed),
    };
    std::atomic_thread_fence(std::memory_order_acquire);
    if (before % 2 == 0 && positionVersion_.load(std::memory_order_relaxed) == before) {
      return position;
    }
  }
}

}  // namespace composer
