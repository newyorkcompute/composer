#include <vector>

#include "biquad.h"
#include "device-sound.h"

namespace composer {

namespace {

/// Filters in a row.
class Biquads : public DeviceSound {
 public:
  void continueFrom(const DeviceSound& other) override {
    memory_ = static_cast<const Biquads&>(other).memory_;
  }

  void process(float* left, float* right, int frames, const Sidechain&) override {
    for (size_t index = 0; index < filters_.size(); index += 1) {
      filters_[index].process(memory_[index].sides[0], left, frames);
      filters_[index].process(memory_[index].sides[1], right, frames);
    }
  }

 protected:
  Biquads(size_t count, double sampleRate) : sampleRate_(sampleRate), filters_(count), memory_(count) {}

  double sampleRate_;
  std::vector<Biquad> filters_;

 private:
  struct BothSides {
    Biquad::Memory sides[2];
  };
  std::vector<BothSides> memory_;
};

class Eq : public Biquads {
 public:
  explicit Eq(double sampleRate) : Biquads(4, sampleRate) {}

  void set(const float* settings) override {
    filters_[0] = Biquad::shelf(true, settings[0], settings[1], sampleRate_);
    filters_[1] = Biquad::peak(settings[2], settings[3], settings[4], sampleRate_);
    filters_[2] = Biquad::peak(settings[5], settings[6], settings[7], sampleRate_);
    filters_[3] = Biquad::shelf(false, settings[8], settings[9], sampleRate_);
  }
};

class Filter : public Biquads {
 public:
  explicit Filter(double sampleRate) : Biquads(2, sampleRate) {}

  void set(const float* settings) override {
    filters_[0] = Biquad::cut(true, settings[0], settings[1], sampleRate_);
    filters_[1] = Biquad::cut(false, settings[2], settings[3], sampleRate_);
  }
};

}  // namespace

std::unique_ptr<DeviceSound> createEq(double sampleRate) { return std::make_unique<Eq>(sampleRate); }

std::unique_ptr<DeviceSound> createFilter(double sampleRate) {
  return std::make_unique<Filter>(sampleRate);
}

}  // namespace composer
