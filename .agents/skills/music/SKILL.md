---
name: music
description: Generate music using ElevenLabs Music API. Use when creating instrumental tracks, songs with lyrics, background music, jingles, or any AI-generated music composition. Supports prompt-based generation, composition plans for granular control, and detailed output with metadata.
license: MIT
compatibility: Requires internet access and an ElevenLabs API key (ELEVENLABS_API_KEY).
metadata: {"openclaw": {"requires": {"env": ["ELEVENLABS_API_KEY"]}, "primaryEnv": "ELEVENLABS_API_KEY"}}
---

# ElevenLabs Music Generation

Generate music from text prompts — instrumental tracks, songs with lyrics, finetuned styles, and fine-grained control via composition plans.

> **Setup:** See [Installation Guide](references/installation.md). For JavaScript, use `@elevenlabs/*` packages only.

REST endpoints default to `music_v1`. All examples below pass `music_v2_5`, the current Composer generation model, unless noted otherwise.

## Provider boundary

Composer routes music IPC through `MusicProviderRegistry` → `MusicAudioProvider` (`apps/desktop/src/main/music-providers/`). ElevenLabs (`ElevenLabsMusicProvider` + `packages/ai-music`, with project files and paid upload checks in `music-service.ts`) is one. Lyria (`LyriaMusicProvider` + `packages/ai-music`) uses the Gemini Interactions API at `v1beta` with `GEMINI_API_KEY` / Settings. It uses `lyria-4`. `MusicProviderRegistry.getFor(capability)` picks the provider for a job: the chosen one if it can do it, or else another that can and has a key. Capability flags and prices live in `apps/desktop/src/shared/music-provider.ts`, and what the chat is told about each provider in `apps/desktop/src/main/music-guidance.ts`. Do not call provider URLs from the renderer; keep adding backends as new `MusicAudioProvider` implementations.

## Composer support matrix (current implementation)

As of 2026-12-24, verified against `apps/desktop/src/main/music-service.ts`, `apps/desktop/src/main/music-providers/`, `apps/desktop/src/main/music-finetune-service.ts`, `apps/desktop/src/main/ipc/registerMusicFinetuneIpcHandlers.ts`, and `apps/desktop/src/main/music-finetune-selection-service.ts`:

| Area | Status |
|------|--------|
| Direct main-process REST (`POST /v1/music/detailed/stream` compose, `POST /v1/music/plan` draft) | **Implemented** — no ElevenLabs JS SDK in Electron main process |
| Credentials via `ElevenLabsSettingsService` (secure store + env fallback) | **Implemented** — never expose keys in renderer/tests |
| Gemini / Lyria credentials via `GeminiSettingsService` (`GEMINI_API_KEY` or `GOOGLE_API_KEY`) | **Implemented** — Settings stores the key; Lyria uses Interactions API `v1beta` |
| Active music provider selection (`elevenlabs` \| `lyria`) | **Implemented** — Settings and the model menu in the chat box; Lyria until the user picks, if both have a key |
| Prompt compose | **Implemented** |
| Composition-plan draft + compose | **Implemented** — always ElevenLabs, also when Lyria is chosen |
| `music_v2_5` + `mp3_48000_192` output | **Implemented** — new generations use `music_v2_5`; stored project clips may still show historical `modelId` `music_v2` |
| Prompt path duration cap | **10 minutes** (Lyria: 5 minutes) |
| Lyrics on the prompt path | **Implemented** — appended under `Lyrics:`; prompt and lyrics share the API's 4,100 characters |
| `store_for_inpainting` | **Implemented** — always sent, because later edits name the song by its ID |
| Composition-plan path duration cap | **10 minutes** (3 s–600 s total across chunks) |
| User prompt length (UI) | **1,600 characters** before DAW-context wrapping |
| `force_instrumental` on prompt path | **Implemented** — Composer defaults to `true` unless explicitly disabled (`forceInstrumental: false`); ElevenLabs REST default is `false`. Not sent for plan-based compose. |
| Cancellation (`music:cancel` IPC + abort signals) | **Implemented** |
| Duration-aware timeouts, retries, provider error diagnostics (`request_id`, suggestions) | **Implemented** |
| Atomic plan-section previews (agent/project preview store) | **Implemented** |
| Upload for inpainting (main-process only; no general upload UI) | **Implemented** — paid upload happens only inside inpaint when no stored provider song ID |
| Selected-clip inpainting (`music:inpaint`) | **Implemented** — requires upload-cost confirmation when needed |
| Selected-clip reference conditioning (`music:generate-with-reference`) | **Implemented** — upload confirmation when needed; separate generation billing |
| Provider stem separation (`/v1/music/stem-separation`) | **Implemented** — always ElevenLabs, also when Lyria is chosen; six stems, or two with `vocalsOnly` |
| Detailed SSE progress + stream metadata (composition plan, song metadata, word timestamps, waveform visual) | **Implemented** — ordinary prompt/plan generation |
| Raw `music.stream`, multipart `compose_detailed` | **Not implemented** |
| Music finetunes / Sound Profiles (`finetune_id`, `finetune_strength`) | **Implemented** — Settings list/create/get/update/delete, main-process training file picker, status polling, completed-only selection + strength (`finetune_strength` greater than 0 up to 1, default 1), injected into prompt/plan/inpaint/reference generation. Tier, copyright, and training limits are provider-enforced. |
| Video-to-music | **Not implemented** |
| Local WAV stem bounce (export) | **Implemented** — separate from provider stem separation |
| `sign_with_c2pa`, `use_phonetic_names`, `seed` | **Not implemented** |

When extending Composer, keep ElevenLabs HTTP in `music-service.ts` behind `ElevenLabsMusicProvider`, and route new backends through `MusicAudioProvider`. Do not add `@elevenlabs/elevenlabs-js` to the packaged main-process bundle.

## Quick Start

### Python

```python
from elevenlabs import ElevenLabs

client = ElevenLabs()

audio = client.music.compose(
    prompt="A chill lo-fi hip hop beat with jazzy piano chords",
    music_length_ms=30000,
    model_id="music_v2_5",
)

with open("output.mp3", "wb") as f:
    for chunk in audio:
        f.write(chunk)
```

### TypeScript

```typescript
import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";
import { createWriteStream } from "fs";

const client = new ElevenLabsClient();
const audio = await client.music.compose({
  prompt: "A chill lo-fi hip hop beat with jazzy piano chords",
  musicLengthMs: 30000,
  modelId: "music_v2_5",
});
audio.pipe(createWriteStream("output.mp3"));
```

### CLI

```bash
elevenlabs music compose \
  --prompt "A chill lo-fi beat" \
  --music-length-ms 30000 \
  --model-id music_v2_5 \
  --output output.mp3
```

## Methods

| Method | Description |
|--------|-------------|
| `music.compose` | Generate audio from a prompt or composition plan |
| `music.stream` | Stream audio chunks as they are generated (paid plans) |
| `music.composition_plan.create` | Generate a structured plan for fine-grained control |
| `music.compose_detailed` | Generate audio + composition plan + metadata |
| `music.compose_detailed_stream` | Stream audio, metadata, and optional timestamps as SSE |
| `music.upload` | Upload audio for inpainting; optional plan extraction or timestamps |
| `music.separate_stems` | Separate audio into stems (ZIP download) |
| `music.video_to_music` | Generate background music from uploaded video files |
| `music.finetunes.list` | List accessible music finetunes |
| `music.finetunes.create` | Train a music finetune from uploaded audio |
| `music.finetunes.get` | Retrieve finetune status and metadata |
| `music.finetunes.update` | Update finetune metadata or visibility |
| `music.finetunes.delete` | Delete a music finetune |

See [API Reference](references/api_reference.md) for parameters, limits, endpoint differences, and REST-vs-SDK response shapes.

## Music Finetunes

Create a finetune with [`POST /v1/music/finetunes`](https://elevenlabs.io/docs/api-reference/music/finetunes/create), poll [`GET /v1/music/finetunes/{id}`](https://elevenlabs.io/docs/api-reference/music/finetunes/get) until `status` is `completed`, then pass the returned `id` as `finetune_id` when composing.

Use [list](https://elevenlabs.io/docs/api-reference/music/finetunes/list), [update](https://elevenlabs.io/docs/api-reference/music/finetunes/update), and [delete](https://elevenlabs.io/docs/api-reference/music/finetunes/delete) to manage finetunes you can access (private, workspace-shared, or ElevenLabs-curated public finetunes).

Inpainting, audio-reference conditioning, and finetunes are distinct — see [API Reference](references/api_reference.md#inpainting-and-audio-references). `force_instrumental` is **prompt-only** (REST default `false`; Composer prompt path defaults to `true`).

## Composition Plans

`music_v2` and `music_v2_5` plans are ordered `chunks` with `text` (up to 6,132 characters per chunk), `duration_ms`, `positive_styles`, `negative_styles`, and `context_adherence` (`low` / `medium` / `high`, default `high`). Up to 30 chunks, each 3–120 s, total 3 s–10 min.

Draft a plan (optionally omit `music_length_ms` and let the model choose length), edit chunks, then compose:

```python
plan = client.music.composition_plan.create(
    prompt="An epic orchestral piece building to a climax",
    music_length_ms=60000,
    model_id="music_v2_5",
)
plan["chunks"][0]["text"] = "[Intro]\nQuiet strings rising"
audio = client.music.compose(composition_plan=plan, model_id="music_v2_5")
```

Put genre, instrumentation, and vocal style in `positive_styles`, not in `text`. The first chunk's styles set the overall tone — include 6–7 styles there.

## Video to Music

[`POST /v1/music/video-to-music`](https://elevenlabs.io/docs/api-reference/music/video-to-music) generates score from 1–10 videos (≤200 MB, ≤600 s combined). Optional `description` (up to 1,000 characters) and up to 10 `tags`. Defaults to `music_v1`; pass `model_id="music_v2_5"` when calling the API. **Not implemented in Composer.** See [API Reference](references/api_reference.md#video_to_music).

## Output Formats

Set `output_format` as a query parameter. With `auto`, `music_v1` selects `mp3_44100_128` and `music_v2` / `music_v2_5` select `mp3_48000_192`. Higher-bitrate MP3 options for v2-family models include `mp3_48000_240` and `mp3_48000_320`.

## Streaming

`music.stream` and `music.compose_detailed_stream` are available on paid plans. Body fields mostly match [compose](references/api_reference.md#compose) / [compose_detailed](references/api_reference.md#compose_detailed), but each endpoint omits or adds options — see [stream](references/api_reference.md#stream) and [compose_detailed_stream](references/api_reference.md#compose_detailed_stream).

## Stem Separation

[`POST /v1/music/stem-separation`](https://elevenlabs.io/docs/api-reference/music/separate-stems) accepts an audio file and returns a ZIP of stems. `stem_variation_id` is `six_stems_v1` (default) or `two_stems_v1`. Latency scales with file length. Apply mutes the original track and adds one track per stem; one Undo restores the original.

## Content Restrictions

- Cannot reference specific artists, bands, or copyrighted lyrics
- `bad_prompt` errors include a `prompt_suggestion` with alternative phrasing
- `bad_composition_plan` errors include a `composition_plan_suggestion`
- Upload and finetune training audio are copyright-checked; confirm plan-specific pricing and ownership terms on ElevenLabs

## Error Handling

```python
try:
    audio = client.music.compose(
        prompt="...",
        music_length_ms=30000,
        model_id="music_v2_5",
    )
except Exception as e:
    print(f"API error: {e}")
```

Common errors: 401 (invalid key), 422 (invalid params), 429 (rate limit). Error bodies may include `request_id` for support.

## References

- [Installation Guide](references/installation.md)
- [API Reference](references/api_reference.md)
- [Official Music API docs](https://elevenlabs.io/docs/api-reference/music/compose)
