#pragma once

#include <atomic>
#include <memory>
#include <vector>

#include "limiter.h"
#include "live-input.h"
#include "score.h"

namespace composer {

constexpr int MAX_BLOCK_FRAMES = 512;
/// Every change is a crossfade from the old sound to the new, so nothing clicks.
constexpr double CHANGE_FADE_SECONDS = 0.01;

/// What the audio thread is to do when it takes on a new score.
struct Play {
  unsigned id = 0;
  double from = 0;
  double countIn = 0;
  /// Frames after the count-in starts.
  std::vector<Click> countInClicks;
};

/// The loudest sample of each side since the last look, for one track or group.
struct Peaks {
  std::atomic<float> left{0};
  std::atomic<float> right{0};
};

/// Where playback is, as of the newest block. The audio thread writes it, any thread reads it.
struct Position {
  unsigned play = 0;
  /// Of the score being heard.
  unsigned revision = 0;
  bool isPlaying = false;
  /// The song frame that playback started from.
  double startFrame = 0;
  /// When that frame is heard, in milliseconds on the clock given to `render`.
  double startsAtMs = 0;
};

/// Mixes a song. `render` runs on the audio thread, and never allocates, locks or frees. The
/// other functions belong to one control thread.
class Engine {
 public:
  explicit Engine(double sampleRate);
  ~Engine();

  double sampleRate() const { return sampleRate_; }

  /// Take a new version of the song. If it is playing, it plays on from the same beat.
  void setScore(std::shared_ptr<const Score> score);
  void play(Play play);
  void stop();

  /// What a microphone writes to, for the track that the score has it heard through.
  LiveInput& input() { return input_; }

  /// Fills both sides. `heardAtMs` is when the first frame reaches the speakers.
  void render(float* left, float* right, int frames, double heardAtMs);

  /// For an engine without a device: play from the start, so that the next frame rendered is the
  /// song's first. Before that, a second of silence lets plugins and devices settle. The limiter is
  /// left out from here on, since a track on its own goes without, and a file can be limited later.
  void startOffline();

  Position position() const;
  /// Free what the audio thread is done with.
  void collect();

  struct Meters {
    unsigned revision;
    /// Tracks, then groups, then shared effects, then the whole mix as it reaches the limiter.
    std::vector<Peaks> channels;
  };
  /// Levels of the newest score, or null before the first.
  Meters* meters() { return meters_.get(); }

 private:
  struct Plan;
  struct Source;

  void submit(std::unique_ptr<Plan> plan);
  /// The newest plan's source for a track of the next score, or null if none sounds the same.
  std::shared_ptr<Source> findSource(const Score& next, const Track& track) const;
  void takeNextPlan();
  void renderBlock(float* left, float* right, int frames);
  void publish(double heardAtMs);
  /// Until the frame that playback starts from comes out.
  double framesUntilStart() const;
  void skip(long long frames);

  double sampleRate_;
  Limiter limiter_;
  LiveInput input_;
  /// Frames rendered since the engine started.
  long long clock_ = 0;

  // Control thread.
  std::shared_ptr<const Score> score_;
  std::shared_ptr<Meters> meters_;
  /// What the tracks of the newest plan play, for the next one to share.
  std::vector<std::shared_ptr<Source>> sources_;

  // Handed from the control thread to the audio thread, and back to be freed.
  std::atomic<Plan*> next_{nullptr};
  std::atomic<Plan*> retired_{nullptr};

  // Audio thread.
  Plan* current_;
  /// Fades out while `current_` fades in.
  Plan* previous_ = nullptr;
  int fadedFrames_ = 0;
  bool isLimited_ = true;
  std::vector<float> scratch_[2];
  /// This block of the microphone.
  std::vector<float> live_[2];

  // A sequence lock: odd while the position is being written.
  std::atomic<unsigned> positionVersion_{0};
  std::atomic<unsigned> positionPlay_{0};
  std::atomic<unsigned> positionRevision_{0};
  std::atomic<bool> positionIsPlaying_{false};
  std::atomic<double> positionStartFrame_{0};
  std::atomic<double> positionStartsAtMs_{0};
};

}  // namespace composer
