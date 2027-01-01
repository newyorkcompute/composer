#pragma once

#include "export.h"

// Plays effects that someone described in words. A recipe is a list of small blocks, such as a
// filter or an echo, that says what goes into each. It is data and never code, so how much work and
// memory it takes is known before it plays. The rules of effects.h hold here too.

namespace composer {
namespace recipe {

/// The order matches BLOCK_CODES in packages/song/src/recipe-program.ts.
enum Block {
  INPUT, KNOB, NUMBER, ADD, MULTIPLY, MIX, RANGE, BEATS, GAIN, LFO, NOISE, LOWPASS, HIGHPASS, BANDPASS,
  SATURATE, CRUSH, HOLD, FOLLOW, READ, WRITE, REVERB, PITCH, SWAP, WIDTH, PAN, BLOCK_COUNT
};

/// A program is the number of rows, the row that is heard, then the rows. Each has a block, the
/// three rows that go into it, and four numbers that stay as they are. The first is the INPUT.
constexpr int PROGRAM_HEADER = 2;
constexpr int ROW_VALUES = 8;
constexpr int MAX_ROWS = 128;
constexpr int MAX_PROGRAM_VALUES = PROGRAM_HEADER + MAX_ROWS * ROW_VALUES;
constexpr int MAX_KNOBS = 8;
constexpr int MAX_LINES = 4;
/// Most of the work is in these.
constexpr int MAX_SATURATE = 4;
constexpr int MAX_REVERB = 3;
constexpr int MAX_PITCH = 3;

}  // namespace recipe

struct RecipeVoice;

extern "C" {

/// How much memory a voice needs for this program, aligned to 16 bytes. Zero if the program is no
/// good, and then it must not be started.
COMPOSER_EXPORT("recipeBytes") int composer_recipe_bytes(const float* program, int values, float sampleRate);

COMPOSER_EXPORT("startRecipe") void composer_recipe_start(RecipeVoice* voice, const float* program, float sampleRate);

/// Goes on from how `other` sounds now. If that plays another version of the recipe, only the echoes
/// and the reverb go along. Both have to run at the same sample rate.
COMPOSER_EXPORT("carryRecipe") void composer_recipe_carry(RecipeVoice* voice, const RecipeVoice* other);

/// Input and output are stereo, one side after the other, and may be the same memory. Knobs glide.
/// `songFrame` is where the block is in the song. Below zero, the song stands still: then movement
/// runs on, but noise stays quiet.
COMPOSER_EXPORT("processRecipe")
void composer_recipe_process(
    RecipeVoice* voice, const float* knobs, const float* input, float* output, int frames, double songFrame,
    double framesPerBeat);
}

}  // namespace composer
