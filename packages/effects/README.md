# @composer/effects

The sound of Composer's own distortion, saturator, bitcrusher, chorus,
flanger, phaser, tremolo, limiter and gate, in C++.

It is written once for two engines. The app runs it as WebAssembly in an audio worklet, through
`effect-voices.ts`. A native engine can compile `effects.cpp` and use `effects.h`. Both give the
same samples.

`src/effects.wasm` is committed, so you only need a compiler to change the C++:

- `npx nx run effects:build-wasm` builds it again. A test fails if you forget. It needs a clang that
  can build WebAssembly. Apple's can't, so on a Mac run `brew install llvm lld` and set `CXX` to
  Homebrew's `clang++`.
- `npx nx run effects:compare-native` checks that your own processor gives the same samples. Any
  clang will do.

To add an effect, add it to `effects.h`, `effects.cpp` and `EFFECT_TYPES`, then give it settings in
`packages/song/src/track-inserts.ts`, in the same order.
