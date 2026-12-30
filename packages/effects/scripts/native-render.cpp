// Runs every effect natively for compare-native.mjs. It reads a stereo input and another one
// for the ducker to listen to, one side after the other per block, and writes what each effect makes of it.
#include <cstdio>
#include <cstdlib>

#include "../src/effects.h"

using namespace composer;

int main(int count, char** arguments) {
  if (count != 6) return 1;
  const int frames = std::atoi(arguments[2]);
  const int blocks = std::atoi(arguments[3]);
  const int effects = std::atoi(arguments[4]);
  const float sampleRate = static_cast<float>(std::atof(arguments[5]));
  std::FILE* file = std::fopen(arguments[1], "rb");
  if (!file) return 1;

  auto* settings = new float[effects * MAX_SETTINGS];
  auto* input = new float[blocks * 4 * frames];
  auto* output = new float[2 * frames];
  if (std::fread(settings, sizeof(float), effects * MAX_SETTINGS, file) != static_cast<size_t>(effects * MAX_SETTINGS)) return 1;
  if (std::fread(input, sizeof(float), blocks * 4 * frames, file) != static_cast<size_t>(blocks * 4 * frames)) return 1;
  auto* voice = static_cast<Voice*>(std::aligned_alloc(16, composer_voice_bytes()));
  for (int effect = 0; effect < effects; effect++) {
    composer_start(voice, effect, sampleRate);
    composer_move_to(voice, 0.3f);
    for (int block = 0; block < blocks; block++) {
      composer_process(voice, settings + effect * MAX_SETTINGS, input + block * 4 * frames, output, frames);
      std::fwrite(output, sizeof(float), 2 * frames, stdout);
    }
  }
}
