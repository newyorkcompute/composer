#pragma once

// The sound of Composer's own effects. The same source runs in the app today, as WebAssembly in
// an audio worklet, and can be compiled into a native engine. Both give the same samples.
//
// Rules that keep it so: only float arithmetic and square roots, no library functions, no
// allocation, and always `-ffp-contract=off`.

#if defined(__wasm__)
#define COMPOSER_EXPORT(name) __attribute__((export_name(name)))
#else
#define COMPOSER_EXPORT(name)
#endif

namespace composer {

// The order matches EFFECT_TYPES in effect-voices.ts.
enum Effect { DISTORTION, SATURATOR, CHORUS, FLANGER, TREMOLO, PHASER, BITCRUSHER, LIMITER, GATE, UTILITY, DEESSER, DUCKER };

// The settings of each effect, in the order of its knobs (TRACK_INSERT_PARAM_SPECS).
enum DriveSetting { DRIVE_DB, TONE_HZ, WARMTH = TONE_HZ, DRIVE_WET };
enum ChorusSetting { CHORUS_RATE_HZ, CHORUS_DEPTH, CHORUS_WET };
enum FlangerSetting { FLANGER_RATE_HZ, FLANGER_DEPTH, FLANGER_FEEDBACK, FLANGER_WET };
enum TremoloSetting { TREMOLO_RATE_HZ, TREMOLO_DEPTH, TREMOLO_SPREAD };
enum PhaserSetting { PHASER_RATE_HZ, PHASER_DEPTH, PHASER_FEEDBACK, PHASER_WET };
enum BitcrusherSetting { BITS, HELD_RATE_HZ, BITCRUSHER_WET };
enum LimiterSetting { LIMITER_GAIN_DB, CEILING_DB, LIMITER_RELEASE_SECONDS };
enum GateSetting { GATE_THRESHOLD_DB, GATE_RELEASE_SECONDS, FLOOR_DB };
enum UtilitySetting { UTILITY_GAIN_DB, WIDTH, MONO, FLIP_LEFT, FLIP_RIGHT };
enum DeesserSetting { DEESSER_HZ, DEESSER_THRESHOLD_DB, RANGE_DB };
enum DuckerSetting { DUCKER_THRESHOLD_DB, DUCKER_RATIO, DUCKER_ATTACK_SECONDS, DUCKER_RELEASE_SECONDS, DUCKER_KNEE_DB };
constexpr int MAX_SETTINGS = 5;

struct Voice;

extern "C" {

/// How much memory one voice needs, aligned to 16 bytes. The caller owns it.
COMPOSER_EXPORT("voiceBytes") int composer_voice_bytes();

/// How many samples late an effect plays, because it looks ahead. Other channels have to wait as long.
COMPOSER_EXPORT("latencyFrames") int composer_latency_frames(int effect, float sampleRate);

COMPOSER_EXPORT("start") void composer_start(Voice* voice, int effect, float sampleRate);

/// Puts a moving effect at a place in its cycle, from 0 to 1. Without this it runs freely.
COMPOSER_EXPORT("moveTo") void composer_move_to(Voice* voice, float turns);

/// Settings glide from their last values to these over the block. Input and output are stereo,
/// one side after the other, and may be the same memory. For the ducker, both sides of the sound
/// that it listens to come after the two of its own.
COMPOSER_EXPORT("process")
void composer_process(Voice* voice, const float* settings, const float* input, float* output, int frames);
}

}  // namespace composer
