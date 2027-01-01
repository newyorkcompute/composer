# Effects package

`packages/effects` holds the sound of the distortion, saturator, bitcrusher, chorus, flanger, phaser, tremolo, limiter, gate, utility, de-esser and ducker (a compressor that listens to another track) in C++, written once for today's engine and a native one. It also plays recipes: effects made of small blocks, as data. Its README explains how to build it, and how to add an effect or a block.

- After changing the C++, run `npx nx run effects:build-wasm` and commit `effects.wasm`. A test fails if they don't match.
- Use only float arithmetic and square roots, no library functions, and keep `-ffp-contract=off`. Otherwise the two engines sound different.
