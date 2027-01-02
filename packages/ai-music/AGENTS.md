# AI music package

`packages/ai-music` calls the services that make music, Google's Lyria, ElevenLabs, ACE Music and Mureka. It follows the same rules as [the song package](../song/AGENTS.md), and may use `@composer/song` and Node.

- Its tests pass a stand-in `fetch`. Never let one reach a paid service.
- `errors`, `lyria-limits`, `ace-music-limits`, `mureka-limits`, `codex-sound-limits` and `elevenlabs-stem-limits` are also used in the window, so keep Node out of them.
- A paid request to ElevenLabs or Mureka is only repeated after a 429, because any other failure may have been charged. ACE Music takes an `Idempotency-Key`, so its requests can be.
- The rest is still in the app: uploading a clip to ElevenLabs once and reusing it in `apps/desktop/src/main/music-service.ts`, and picking a service, previews and takes.
