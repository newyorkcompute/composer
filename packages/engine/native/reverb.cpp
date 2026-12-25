#include <algorithm>
#include <cmath>
#include <map>
#include <memory>
#include <random>
#include <tuple>
#include <vector>

#include "device-sound.h"
#include "fft.h"

namespace composer {

namespace {

/// The first part of the tail is worked out sample by sample, so the reverb adds no delay.
constexpr size_t HEAD_FRAMES = 128;
/// The rest goes through blocks of frequencies: small ones first, then large ones, which cost
/// less. A block has to be full before its echo is due, so blocks start as far in as they are long.
constexpr size_t SMALL_BLOCK_FRAMES = HEAD_FRAMES;
constexpr size_t LARGE_BLOCK_FRAMES = 1024;

using Number = Fft::Number;
/// Left and right.
using Sides = std::vector<float>[2];

/// The frequencies of both sides, for as many blocks as a stretch of the tail has.
struct Spectra {
  size_t bins;
  std::vector<Number> sides[2];

  Spectra(size_t blocks, size_t blockFrames) : bins(blockFrames + 1) {
    for (auto& side : sides) side.resize(blocks * bins);
  }
  size_t blocks() const { return sides[0].size() / bins; }
  Number* block(int side, size_t index) { return sides[side].data() + index * bins; }
  const Number* block(int side, size_t index) const { return sides[side].data() + index * bins; }
};

/// Both sides go through one transform, as its real and its imaginary part. This takes them apart.
void splitSides(const std::vector<Number>& both, Number* left, Number* right, size_t bins) {
  const size_t size = both.size();
  for (size_t bin = 0; bin < bins; bin += 1) {
    const Number one = both[bin];
    const Number other = std::conj(both[(size - bin) % size]);
    left[bin] = (one + other) * 0.5f;
    const Number turned = (one - other) * 0.5f;
    right[bin] = {turned.imag(), -turned.real()};
  }
}

/// The opposite of `splitSides`.
void joinSides(const Number* left, const Number* right, std::vector<Number>& both, size_t bins) {
  const size_t size = both.size();
  for (size_t bin = 0; bin < bins; bin += 1) {
    const Number turned(-right[bin].imag(), right[bin].real());
    both[(size - bin) % size] = std::conj(left[bin] - turned);
    both[bin] = left[bin] + turned;
  }
}

/// The frames of the tail from `from` to `to`, in blocks.
struct Stretch {
  size_t blockFrames;
  Fft fft;
  Spectra spectra;

  Stretch(const Sides& tail, size_t from, size_t to, size_t blockFrames)
      : blockFrames(blockFrames),
        fft(2 * blockFrames),
        spectra(from < to ? (to - from + blockFrames - 1) / blockFrames : 0, blockFrames) {
    std::vector<Number> both(fft.size());
    const float scale = 1 / static_cast<float>(fft.size());
    for (size_t block = 0; block < spectra.blocks(); block += 1) {
      std::fill(both.begin(), both.end(), Number());
      const size_t start = from + block * blockFrames;
      for (size_t frame = start; frame < std::min(to, start + blockFrames); frame += 1) {
        both[frame - start] = Number(tail[0][frame], tail[1][frame]) * scale;
      }
      fft.forward(both.data());
      splitSides(both, spectra.block(0, block), spectra.block(1, block), spectra.bins);
    }
  }
};

/// Noise that dies away, as Tone.js makes it for the browser's engine.
struct Tail {
  Sides head;
  Stretch small;
  Stretch large;

  static std::shared_ptr<const Tail> of(double sampleRate, float decay, float preDelay) {
    // Every version of the song has its own reverb, but most sound like the one before.
    static std::map<std::tuple<double, float, float>, std::weak_ptr<const Tail>> known;
    std::erase_if(known, [](const auto& entry) { return entry.second.expired(); });
    auto& entry = known[{sampleRate, decay, preDelay}];
    auto tail = entry.lock();
    if (!tail) {
      Sides sides;
      fill(sides, sampleRate, decay, preDelay);
      tail = std::make_shared<const Tail>(sides);
      entry = tail;
    }
    return tail;
  }

  explicit Tail(const Sides& sides)
      : small(sides, HEAD_FRAMES, std::min(LARGE_BLOCK_FRAMES, sides[0].size()), SMALL_BLOCK_FRAMES),
        large(sides, LARGE_BLOCK_FRAMES, sides[0].size(), LARGE_BLOCK_FRAMES) {
    for (int side = 0; side < 2; side += 1) {
      head[side].assign(sides[side].begin(), sides[side].begin() + HEAD_FRAMES);
    }
  }

 private:
  static void fill(Sides& sides, double sampleRate, double decay, double preDelay) {
    const auto frames = std::max(HEAD_FRAMES, static_cast<size_t>((decay + preDelay) * sampleRate));
    const double fall = std::log(decay + 1) / std::log(200);
    // From here on it goes straight down to silence.
    const double lastPart = 0.9 * decay;
    // The same noise each time, so that a song always sounds the same.
    std::minstd_rand random(1);
    double power = 0;
    for (auto& side : sides) side.resize(frames);
    for (size_t frame = 0; frame < frames; frame += 1) {
      const double seconds = static_cast<double>(frame) / sampleRate - preDelay;
      double level = seconds < 0 ? 0 : std::exp(-std::min(seconds, lastPart) / fall);
      if (seconds > lastPart) level *= std::max(0.0, (decay - seconds) / (decay - lastPart));
      for (auto& side : sides) {
        const double noise = 2 * static_cast<double>(random()) / decltype(random)::max() - 1;
        side[frame] = static_cast<float>(noise * level);
        power += side[frame] * side[frame];
      }
    }
    // The browser evens out the loudness of tails like this.
    const double loudness = std::sqrt(power / (2 * static_cast<double>(frames)));
    const auto scale = static_cast<float>(0.00125 * 44100 / sampleRate / loudness);
    for (auto& side : sides) {
      for (auto& sample : side) sample *= scale;
    }
  }
};

/// Plays one stretch of the tail for all the sound that has come in.
class StretchPlayer {
 public:
  explicit StretchPlayer(const Stretch& stretch)
      : stretch_(stretch),
        heard_(stretch.spectra.blocks(), stretch.blockFrames),
        echoes_(1, stretch.blockFrames),
        both_(stretch.fft.size()) {
    for (auto& side : input_) side.resize(stretch.fft.size());
    for (auto& side : output_) side.resize(stretch.blockFrames);
  }

  void continueFrom(const StretchPlayer& other) {
    for (int side = 0; side < 2; side += 1) {
      std::copy(other.input_[side].begin(), other.input_[side].end(), input_[side].begin());
      std::copy(other.output_[side].begin(), other.output_[side].end(), output_[side].begin());
    }
    filled_ = other.filled_;
    // Another tail may be shorter or longer. The newest blocks come along.
    const size_t blocks = heard_.blocks();
    const size_t otherBlocks = other.heard_.blocks();
    newest_ = 0;
    for (size_t age = 0; age < blocks; age += 1) {
      const size_t to = (blocks - age) % blocks;
      for (int side = 0; side < 2; side += 1) {
        if (age < otherBlocks) {
          const size_t from = (other.newest_ + otherBlocks - age) % otherBlocks;
          std::copy_n(other.heard_.block(side, from), heard_.bins, heard_.block(side, to));
        } else {
          std::fill_n(heard_.block(side, to), heard_.bins, Number());
        }
      }
    }
  }

  /// Up to the end of a block at a time.
  int framesLeft() const { return static_cast<int>(stretch_.blockFrames - filled_); }

  /// Adds the echoes to `output`.
  void process(const float* const input[2], float* const output[2], int frames) {
    for (int side = 0; side < 2; side += 1) {
      std::copy_n(input[side], frames, input_[side].begin() + static_cast<long>(stretch_.blockFrames + filled_));
      for (int frame = 0; frame < frames; frame += 1) output[side][frame] += output_[side][filled_ + frame];
    }
    filled_ += static_cast<size_t>(frames);
    if (filled_ == stretch_.blockFrames) finishBlock();
  }

 private:
  void finishBlock() {
    const size_t size = stretch_.fft.size();
    const size_t bins = heard_.bins;
    const size_t blocks = heard_.blocks();
    filled_ = 0;
    if (blocks == 0) return;
    newest_ = (newest_ + 1) % blocks;
    for (size_t frame = 0; frame < size; frame += 1) both_[frame] = {input_[0][frame], input_[1][frame]};
    stretch_.fft.forward(both_.data());
    splitSides(both_, heard_.block(0, newest_), heard_.block(1, newest_), bins);

    for (int side = 0; side < 2; side += 1) {
      Number* sum = echoes_.block(side, 0);
      std::fill_n(sum, bins, Number());
      for (size_t age = 0; age < blocks; age += 1) {
        const Number* heard = heard_.block(side, (newest_ + blocks - age) % blocks);
        const Number* tail = stretch_.spectra.block(side, age);
        for (size_t bin = 0; bin < bins; bin += 1) sum[bin] += Fft::times(heard[bin], tail[bin]);
      }
    }
    joinSides(echoes_.block(0, 0), echoes_.block(1, 0), both_, bins);
    stretch_.fft.backward(both_.data());
    for (size_t frame = 0; frame < stretch_.blockFrames; frame += 1) {
      const Number sound = both_[stretch_.blockFrames + frame];
      output_[0][frame] = sound.real();
      output_[1][frame] = sound.imag();
    }
    for (auto& side : input_) std::copy(side.begin() + static_cast<long>(stretch_.blockFrames), side.end(), side.begin());
  }

  const Stretch& stretch_;
  /// The block before, and the one being filled.
  Sides input_;
  Sides output_;
  size_t filled_ = 0;
  Spectra heard_;
  size_t newest_ = 0;
  Spectra echoes_;
  std::vector<Number> both_;
};

class Reverb : public DeviceSound {
 public:
  Reverb(double sampleRate, float decay, float preDelay, float amount)
      : tail_(Tail::of(sampleRate, decay, preDelay)),
        small_(tail_->small),
        large_(tail_->large),
        // As in the delay.
        dry_(static_cast<float>(std::cos(amount * std::acos(0.0)))),
        wet_(static_cast<float>(std::sin(amount * std::acos(0.0)))) {}

  void continueFrom(const DeviceSound& other) override {
    const auto& known = static_cast<const Reverb&>(other);
    small_.continueFrom(known.small_);
    large_.continueFrom(known.large_);
    for (int side = 0; side < 2; side += 1) std::copy_n(known.recent_[side], HEAD_FRAMES, recent_[side]);
  }

  void process(float* left, float* right, int frames) override {
    int count = 0;
    for (int done = 0; done < frames; done += count) {
      count = std::min({frames - done, small_.framesLeft(), large_.framesLeft()});
      processPart(left + done, right + done, count);
    }
  }

 private:
  /// At most a small block.
  void processPart(float* left, float* right, int frames) {
    float* const sides[2] = {left, right};
    float leftEchoes[SMALL_BLOCK_FRAMES] = {};
    float rightEchoes[SMALL_BLOCK_FRAMES] = {};
    float* const echoes[2] = {leftEchoes, rightEchoes};
    for (int side = 0; side < 2; side += 1) {
      const float* now = recent_[side] + HEAD_FRAMES;
      std::copy_n(sides[side], frames, recent_[side] + HEAD_FRAMES);
      for (size_t late = 0; late < HEAD_FRAMES; late += 1) {
        const float level = tail_->head[side][late];
        for (int frame = 0; frame < frames; frame += 1) echoes[side][frame] += level * now[frame - static_cast<int>(late)];
      }
      std::copy_n(recent_[side] + frames, HEAD_FRAMES, recent_[side]);
    }
    small_.process(sides, echoes, frames);
    large_.process(sides, echoes, frames);
    for (int side = 0; side < 2; side += 1) {
      for (int frame = 0; frame < frames; frame += 1) {
        sides[side][frame] = dry_ * sides[side][frame] + wet_ * echoes[side][frame];
      }
    }
  }

  std::shared_ptr<const Tail> tail_;
  StretchPlayer small_;
  StretchPlayer large_;
  float dry_;
  float wet_;
  /// The last frames that came in, and room for the next.
  float recent_[2][HEAD_FRAMES + SMALL_BLOCK_FRAMES] = {};
};

}  // namespace

std::unique_ptr<DeviceSound> createReverb(const Device& device, double sampleRate) {
  const float* settings = device.settings;
  // Long enough for any setting of the knobs, short enough for the memory.
  const float decay = std::clamp(settings[0], 0.01f, 10.f);
  const float preDelay = std::clamp(settings[1], 0.f, 1.f);
  return std::make_unique<Reverb>(sampleRate, decay, preDelay, settings[2]);
}

}  // namespace composer
