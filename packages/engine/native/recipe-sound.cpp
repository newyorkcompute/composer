#include <algorithm>
#include <new>

#include "../../effects/src/recipe.h"
#include "device-sound.h"

namespace composer {

namespace {

constexpr std::align_val_t VOICE_ALIGNMENT{16};

static_assert(recipe::MAX_KNOBS <= MAX_DEVICE_SETTINGS);

struct FreeVoice {
  void operator()(RecipeVoice* voice) const { ::operator delete(static_cast<void*>(voice), VOICE_ALIGNMENT); }
};

int bytesFor(const std::vector<float>& program, double sampleRate) {
  return composer_recipe_bytes(program.data(), static_cast<int>(program.size()), static_cast<float>(sampleRate));
}

/// An effect that someone described in words. The effects package plays it, in both engines.
class RecipeSound : public DeviceSound {
 public:
  RecipeSound(const Device& device, double sampleRate, double framesPerBeat) : framesPerBeat_(framesPerBeat) {
    void* memory = ::operator new(static_cast<size_t>(bytesFor(device.program, sampleRate)), VOICE_ALIGNMENT);
    voice_.reset(static_cast<RecipeVoice*>(memory));
    composer_recipe_start(voice_.get(), device.program.data(), static_cast<float>(sampleRate));
  }

  void continueFrom(const DeviceSound& other) override {
    composer_recipe_carry(voice_.get(), static_cast<const RecipeSound&>(other).voice_.get());
  }

  void goTo(const Place& place) override { songFrame_ = place.isMoving ? place.frame : -1; }

  void set(const float* settings) override { std::copy_n(settings, recipe::MAX_KNOBS, knobs_); }

  int framesPerSet() const override { return BROWSER_BLOCK_FRAMES; }

  void process(float* left, float* right, int frames, const Sidechain&) override {
    float block[2 * BROWSER_BLOCK_FRAMES];
    for (int done = 0; done < frames; done += BROWSER_BLOCK_FRAMES) {
      const int count = std::min(BROWSER_BLOCK_FRAMES, frames - done);
      std::copy_n(left + done, count, block);
      std::copy_n(right + done, count, block + count);
      const double songFrame = songFrame_ < 0 ? songFrame_ : songFrame_ + done;
      composer_recipe_process(voice_.get(), knobs_, block, block, count, songFrame, framesPerBeat_);
      std::copy_n(block, count, left + done);
      std::copy_n(block + count, count, right + done);
    }
  }

 private:
  double framesPerBeat_;
  double songFrame_ = -1;
  float knobs_[recipe::MAX_KNOBS] = {};
  std::unique_ptr<RecipeVoice, FreeVoice> voice_;
};

}  // namespace

bool isPlayableRecipe(const std::vector<float>& program, double sampleRate) { return bytesFor(program, sampleRate) > 0; }

std::unique_ptr<DeviceSound> createRecipe(const Device& device, double sampleRate, double framesPerBeat) {
  return std::make_unique<RecipeSound>(device, sampleRate, framesPerBeat);
}

}  // namespace composer
