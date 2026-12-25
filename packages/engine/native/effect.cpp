#include <algorithm>
#include <cmath>
#include <cstring>
#include <new>

#include "../../effects/src/effects.h"
#include "device-sound.h"

namespace composer {

namespace {

/// As in the app's audio worklet, since settings glide to their new values over one block.
constexpr int EFFECT_BLOCK_FRAMES = 128;
constexpr std::align_val_t VOICE_ALIGNMENT{16};

static_assert(MAX_SETTINGS <= MAX_DEVICE_SETTINGS);
static_assert(GATE + 1 == EQ);

struct FreeVoice {
  void operator()(Voice* voice) const { ::operator delete(static_cast<void*>(voice), VOICE_ALIGNMENT); }
};

/// The sound comes from the effects package, as in the browser's engine.
class EffectSound : public DeviceSound {
 public:
  EffectSound(const Device& device, float sampleRate) : device_(device) {
    void* memory = ::operator new(static_cast<size_t>(composer_voice_bytes()), VOICE_ALIGNMENT);
    voice_.reset(static_cast<Voice*>(memory));
    composer_start(voice_.get(), device.type, sampleRate);
  }

  void continueFrom(const DeviceSound& other) override {
    const Voice* voice = static_cast<const EffectSound&>(other).voice_.get();
    std::memcpy(static_cast<void*>(voice_.get()), voice, static_cast<size_t>(composer_voice_bytes()));
  }

  void moveTo(double seconds) override {
    const int type = device_.type;
    const bool isMoving = type == CHORUS || type == FLANGER || type == PHASER || type == TREMOLO;
    if (!isMoving) return;
    // The first setting of these is how often they move back and forth each second.
    composer_move_to(voice_.get(), static_cast<float>(std::fmod(device_.settings[0] * seconds, 1)));
  }

  void process(float* left, float* right, int frames) override {
    alignas(16) float block[2 * EFFECT_BLOCK_FRAMES];
    for (int done = 0; done < frames; done += EFFECT_BLOCK_FRAMES) {
      const int count = std::min(EFFECT_BLOCK_FRAMES, frames - done);
      std::copy_n(left + done, count, block);
      std::copy_n(right + done, count, block + count);
      composer_process(voice_.get(), device_.settings, block, block, count);
      std::copy_n(block, count, left + done);
      std::copy_n(block + count, count, right + done);
    }
  }

 private:
  Device device_;
  std::unique_ptr<Voice, FreeVoice> voice_;
};

}  // namespace

std::unique_ptr<DeviceSound> createEffect(const Device& device, double sampleRate) {
  return std::make_unique<EffectSound>(device, static_cast<float>(sampleRate));
}

}  // namespace composer
