# Music API Reference

Authoritative source: [ElevenLabs Music API docs](https://elevenlabs.io/docs/api-reference/music/compose).

## Defaults and response shapes

- **REST defaults:** `model_id` defaults to `music_v1` on compose, plan, detailed, stream, and video-to-music. Always pass `music_v2_5` (Composer’s current generation model) unless you explicitly need a legacy model.
- **Composer storage:** New generations persist `model_id` `music_v2_5`. Stored project clips may still carry historical `music_v2` metadata.
- **`output_format=auto`:** selects `mp3_44100_128` for `music_v1` and `mp3_48000_192` for `music_v2` and `music_v2_5`. Higher-bitrate MP3 options for v2-family models include `mp3_48000_240` and `mp3_48000_320`. See each endpoint for the full allowed format list.
- **Audio-only compose/stream (`POST /v1/music`, `/stream`):** return a single audio file download (raw bytes).
- **`compose_detailed` (`POST /v1/music/detailed`):** REST returns `multipart/mixed` with JSON metadata plus binary audio. Python/TypeScript SDKs wrap this as an object with `json` (Python) or parsed metadata (TypeScript), `audio`, `filename`, and optional `song_id` / `songId`.
- **`compose_detailed_stream`:** REST streams `text/event-stream` (SSE) events. SDKs expose an async iterator of parsed events.
- **Upload / stem separation / finetune create:** multipart requests; upload and finetune create return JSON; stem separation returns a ZIP archive.
- **IDs:** error responses may include `request_id` in the body and/or `request-id` / `x-request-id` headers. Successful generations can surface `song_id` in detailed responses, upload responses, and (per recent API updates) generation response metadata/headers when songs are stored or referenced.

## Table of Contents

- [compose](#compose)
- [stream](#stream)
- [composition_plan.create](#composition_plancreate)
- [compose_detailed](#compose_detailed)
- [compose_detailed_stream](#compose_detailed_stream)
- [upload](#upload)
- [separate_stems](#separate_stems)
- [video_to_music](#video_to_music)
- [finetunes](#finetunes)
- [Inpainting and audio references](#inpainting-and-audio-references)
- [Error Handling](#error-handling)

## compose

`POST /v1/music` — generate music from a text prompt or a `music_v2` / `music_v2_5` composition plan. Returns an audio stream.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `prompt` | string | Yes* | Description of desired music |
| `composition_plan` | object | Yes* | Pre-defined composition plan (alternative to `prompt`) |
| `music_length_ms` | integer | No | Duration in milliseconds (3,000–600,000) when using `prompt`; if omitted, the model chooses. Must not be sent with `composition_plan`. |
| `model_id` | string | No | Music model. REST defaults to `music_v1`. |
| `seed` | integer | No | Random seed for more consistent generation; cannot be used with `prompt` |
| `force_instrumental` | boolean | No | Guarantee instrumental output. **Prompt mode only.** REST default `false`. |
| `use_phonetic_names` | boolean | No | Phonetically spell proper names in generated lyrics; original names preserved in word timestamps when returned |
| `finetune_id` | string | No | ID of a completed music finetune to use |
| `finetune_strength` | number | No | Finetune influence strength when `finetune_id` is set. Greater than 0 up to 1 (inclusive); defaults to `1`. Lower values leave more room for prompt steering. |
| `generation_mode` | string | No | Optional prompt-mode generation hint. **Prompt mode only.** |
| `lyrics_text` | string | No | Lyrics text for the generation |
| `store_for_inpainting` | boolean | No | Store the generated song under a `song_id` for later inpainting workflows |
| `sign_with_c2pa` | boolean | No | Sign generated MP3 output with C2PA metadata. MP3 only. REST default `false`. |
| `respect_sections_durations` | boolean | No | Enforce exact `duration_ms` per plan chunk. Ignored for `music_v2` and `music_v2_5`. |
| `output_format` | string | No | Query parameter for output codec/sample-rate/bitrate |

*Provide either `prompt` or `composition_plan`, not both.

### Python

```python
audio = client.music.compose(
    prompt="An upbeat electronic track with synth leads",
    music_length_ms=30000,
    model_id="music_v2_5",
)

with open("output.mp3", "wb") as f:
    for chunk in audio:
        f.write(chunk)
```

### TypeScript

```typescript
const audio = await client.music.compose({
  prompt: "An upbeat electronic track with synth leads",
  musicLengthMs: 30000,
  modelId: "music_v2_5",
});

const writeStream = createWriteStream("output.mp3");
audio.pipe(writeStream);
```

### With Composition Plan

```python
plan = client.music.composition_plan.create(
    prompt="A jazz ballad with piano and saxophone",
    music_length_ms=60000,
    model_id="music_v2_5",
)

audio = client.music.compose(composition_plan=plan, model_id="music_v2_5")
```

## stream

`POST /v1/music/stream` — mostly the same body parameters as [`compose`](#compose), but differs by endpoint. Returns iterable/async-iterable audio chunks instead of a single response. Available on paid plans only.

Compared to [`compose`](#compose), the [stream endpoint](https://elevenlabs.io/docs/api-reference/music/stream) omits `sign_with_c2pa`, `use_phonetic_names`, and `respect_sections_durations`. It still supports `store_for_inpainting`. The latest CLI also exposes `finetune_strength`, `generation_mode`, `lyrics_text`, and `use_phonetic_names` on stream — confirm against live docs if you rely on a field not listed on the REST page.

## composition_plan.create

`POST /v1/music/plan` — generate a structured composition plan from a prompt. Does not consume generation credits but is rate-limited by tier.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `prompt` | string | Yes | Music description |
| `music_length_ms` | integer | No | Total duration in milliseconds (3,000–600,000). If omitted, the model chooses based on the prompt. |
| `source_composition_plan` | object | No | Existing plan to use as a starting point for the new plan |
| `model_id` | string | No | REST defaults to `music_v1`. Pass `music_v2_5` explicitly for current Composer generations. |

### Plan Structure (`music_v2` / `music_v2_5`)

A plan is an ordered list of `chunks`. Each chunk is either a **generation chunk** or an **audio reference chunk** (see [Inpainting and audio references](#inpainting-and-audio-references)).

| Field | Type | Description |
|-------|------|-------------|
| `chunks` | array | Up to 30 chunks; 3 s to 10 min total |
| `chunks[].text` | string | Section labels (`[Verse 1]`), lyrics, inline cues like `{guitar solo}`. Up to 6,132 characters per chunk on `music_v2` and `music_v2_5` plans. |
| `chunks[].duration_ms` | integer | 3,000–120,000 ms |
| `chunks[].positive_styles` | array&lt;string&gt; | Up to 50 desired qualities (genre, instrumentation, vocal style). English recommended. |
| `chunks[].negative_styles` | array&lt;string&gt; | Up to 50 qualities to avoid |
| `chunks[].context_adherence` | string | `low`, `medium`, or `high` (default `high`) |

### Python

```python
plan = client.music.composition_plan.create(
    prompt="A peaceful ambient track with nature sounds",
    music_length_ms=60000,
    model_id="music_v2_5",
)

plan["chunks"][0]["text"] = "[Intro]\nSoft pad with rain"
audio = client.music.compose(composition_plan=plan, model_id="music_v2_5")
```

## compose_detailed

`POST /v1/music/detailed` — generate music and return composition plan metadata alongside audio.

### Parameters

Same core generation fields as [`compose`](#compose), plus:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `with_timestamps` | boolean | No | Return word-level timestamps in the JSON metadata |
| `with_waveform_visual` | boolean | No | Include low-resolution waveform preview in metadata |

### REST response (`multipart/mixed`)

JSON part fields include `composition_plan`, `song_metadata`, optional `words_timestamps`, optional `waveform_visual` (integer array sampled four times per second, values −1000 to 1000), and `song_id` when stored. Audio is a separate binary part.

### SDK wrapper (Python / TypeScript)

| Field | Description |
|-------|-------------|
| `json` | Composition plan + song metadata (includes lyrics when applicable) |
| `filename` | Suggested output filename |
| `audio` | Audio bytes |
| `song_id` / `songId` | Present when `store_for_inpainting=True` |

### Python

```python
result = client.music.compose_detailed(
    prompt="A pop song about summer adventures",
    music_length_ms=120000,
    model_id="music_v2_5",
    store_for_inpainting=True,
    with_waveform_visual=True,
)

print(result.json)
print(result.song_id)

with open(result.filename, "wb") as f:
    f.write(result.audio)
```

## compose_detailed_stream

`POST /v1/music/detailed/stream` — stream composition plan, metadata, audio chunks, optional word timestamps, optional waveform preview, and completion events as Server-Sent Events.

Mostly the same generation body as [`compose_detailed`](#compose_detailed), but the [detailed stream endpoint](https://elevenlabs.io/docs/api-reference/music/compose-detailed-stream) omits `sign_with_c2pa`. It adds streaming-only delivery (SSE) while sharing `with_timestamps` and `with_waveform_visual`.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `prompt` | string | Yes* | Description of desired music |
| `composition_plan` | object | Yes* | Pre-defined composition plan |
| `music_length_ms` | integer | No | Duration when using `prompt` |
| `model_id` | string | No | REST defaults to `music_v1` |
| `seed` | integer | No | Cannot be used with `prompt` |
| `force_instrumental` | boolean | No | Prompt mode only |
| `use_phonetic_names` | boolean | No | Phonetic proper-name handling (exposed by CLI; confirm on live REST schema) |
| `finetune_id` | string | No | Completed finetune to apply |
| `store_for_inpainting` | boolean | No | Store generated song for later inpainting |
| `with_timestamps` | boolean | No | Include word timestamps in streamed events |
| `with_waveform_visual` | boolean | No | Include waveform preview in streamed events ([live REST docs](https://elevenlabs.io/docs/api-reference/music/compose-detailed-stream); omitted from latest CLI `--help`) |
| `output_format` | string | No | Query parameter |

*Provide either `prompt` or `composition_plan`, not both.

### CLI

```bash
elevenlabs music compose_detailed_stream \
  --prompt "A bright indie pop hook with warm guitars" \
  --music-length-ms 30000 \
  --model-id music_v2_5 \
  --with-timestamps true \
  --output-format auto
```

## upload

`POST /v1/music/upload` — upload audio for inpainting workflows.

Upload pricing matches song generation. Uploaded audio is inspected for copyright; if infringement is detected, half the request cost is still charged.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `file` | file | Yes | Audio file to upload |
| `extract_composition_plan` | boolean \| string | No | If `true` or a model id (`music_v1`, `music_v2`, `music_v2_5`), return an extracted plan. `true` is deprecated and defaults to `music_v1` format. Increases latency. |
| `with_timestamps` | boolean | No | Transcribe and return `words_timestamps`. Increases latency. |
| `with_waveform_visual` | boolean | No | Return `waveform_visual` preview array |

### REST response (JSON)

| Field | Description |
|-------|-------------|
| `song_id` | Unique identifier for the uploaded song |
| `composition_plan` | Extracted plan, or absent when not requested |
| `words_timestamps` | Word-level timestamps when `with_timestamps` is enabled |
| `waveform_visual` | Four samples/second, −1000 to 1000, when `with_waveform_visual` is enabled |

### Python

```python
response = client.music.upload(
    file=open("my-song.mp3", "rb"),
    extract_composition_plan="music_v2_5",
    with_waveform_visual=True,
)
```

### CLI

```bash
elevenlabs music upload \
  --file my-song.mp3 \
  --extract-composition-plan music_v2_5
```

## separate_stems

`POST /v1/music/stem-separation` — separate an audio file into stems. High latency on long files.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `file` | file | Yes | Audio file to separate |
| `stem_variation_id` | string | No | Selects stem layout (for example 2-stem vocals/instrumental vs 4-stem drums/bass/vocals/other). See live docs for allowed values. |
| `sign_with_c2pa` | boolean | No | Sign separated MP3 stems with C2PA |
| `output_format` | string | No | Query parameter; each stem in the ZIP uses this format |

### Response

ZIP archive containing one audio file per stem.

### Python

```python
import io
import zipfile

zip_data = b"".join(
    client.music.separate_stems(file=open("song.mp3", "rb"))
)
with zipfile.ZipFile(io.BytesIO(zip_data)) as archive:
    archive.extractall("stems/")
```

## video_to_music

`POST /v1/music/video-to-music` — generate background music from uploaded video clips. Separate from [`compose`](#compose).

Videos are combined in order before music generation.

### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `videos` | array of files | Yes | 1–10 files, ≤200 MB combined, ≤600 s total duration |
| `description` | string | No | Musical direction (up to 1,000 characters) |
| `tags` | array of strings | No | Up to 10 style tags such as `upbeat` or `cinematic` |
| `model_id` | string | No | REST defaults to `music_v1` |
| `sign_with_c2pa` | boolean | No | Sign generated MP3 with C2PA |
| `output_format` | string | No | Output codec/sample-rate/bitrate |

### CLI

```bash
elevenlabs music video_to_music \
  --videos scene-1.mp4 \
  --description "Cinematic ambient score with a gentle build" \
  --tags cinematic \
  --model-id music_v2_5 \
  --output video-score.mp3
```

The CLI currently accepts one `--videos` file and one `--tags` value per request; use the Python or TypeScript SDK to send multiple videos or tags.

## finetunes

Train custom music models from audio, then pass the finetune `id` as `finetune_id` on compose/detailed/stream requests.

| Method / endpoint | Description |
|-------------------|-------------|
| `music.finetunes.list` / `GET /v1/music/finetunes` | List accessible finetunes (private, workspace-shared, ElevenLabs-curated) with cursor pagination |
| `music.finetunes.create` / `POST /v1/music/finetunes` | Create a finetune from uploaded training audio |
| `music.finetunes.get` / `GET /v1/music/finetunes/{id}` | Retrieve status and metadata; poll until `status` is `completed` |
| `music.finetunes.update` / `PATCH /v1/music/finetunes/{id}` | Update name, tags, or visibility |
| `music.finetunes.delete` / `DELETE /v1/music/finetunes/{id}` | Delete a finetune |

### Create parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | 5–200 characters |
| `primary_genre` | string | Yes | Primary musical genre |
| `files` | files | No | Training audio files |
| `tags` | array&lt;string&gt; | No | Tags to associate |
| `visibility` | string | No | `private` or `workspace` (only these can be set on create) |
| `model_id` | string | No | Base music model to finetune |

### Finetune object (summary)

| Field | Description |
|-------|-------------|
| `id` | Use as `finetune_id` when composing |
| `status` | `pending`, `in_progress`, `completed`, `failed`, or `blocked` |
| `training_progress` | 0.0–1.0 while training |
| `visibility` | `private`, `workspace`, or `public` (curated) |
| `failure_reason` | `audio_processing_failed`, `copyright_violation`, or `training_failed` when applicable |

### Python

```python
import time

finetune = client.music.finetunes.create(
    name="Indie Guitar Bed",
    primary_genre="indie rock",
    files=[open("reference-1.mp3", "rb"), open("reference-2.mp3", "rb")],
    model_id="music_v2_5",
)

while True:
    status = client.music.finetunes.get(finetune.id)
    if status.status == "completed":
        break
    time.sleep(30)

audio = client.music.compose(
    prompt="Warm indie bed with jangly guitars",
    music_length_ms=30000,
    model_id="music_v2_5",
    finetune_id=status.id,
)
```

## Inpainting and audio references

Three related but distinct concepts:

| Concept | What it does | How |
|---------|--------------|-----|
| **Inpainting** | Edit or extend a stored song by replaying unchanged slices and regenerating others | Mix **audio reference chunks** (`song_id` + `range`) with **generation chunks** in one `music_v2` / `music_v2_5` plan |
| **Audio reference / conditioning** | Influence style without copying audio verbatim | Optional `conditioning_ref` + `condition_strength` on a generation chunk (up to 30,000 ms); first-chunk conditioning affects later chunks |
| **Music finetunes** | Bias generation toward a trained style | Pass `finetune_id` on compose/detailed/stream; unrelated to `song_id` slices |

`force_instrumental` applies only to **prompt-based** generation, not composition-plan compose.

### Getting a `song_id`

- Call [`compose`](#compose) or [`compose_detailed`](#compose_detailed) with `store_for_inpainting=true`.
- Call [`upload`](#upload) and read `song_id` from the JSON response.

### Audio reference chunk

| Field | Type | Description |
|-------|------|-------------|
| `song_id` | string | Stored song identifier |
| `range.start_ms` | integer | Start offset |
| `range.end_ms` | integer | End offset (minimum 50 ms span) |

### Generation chunk (inpainting extras)

| Field | Type | Description |
|-------|------|-------------|
| `conditioning_ref.song_id` | string | Song to condition on |
| `conditioning_ref.range` | object | `start_ms` / `end_ms`; up to 30,000 ms |
| `condition_strength` | string | `low`, `medium` (default), `high`, or `xhigh` |

### Constraints

| Constraint | Limit |
|------------|-------|
| Chunks per plan | 30 |
| Chunk duration | 3,000–120,000 ms |
| Total plan duration | 3 s–10 min |
| Conditioning reference duration | up to 30,000 ms |
| Minimum audio reference range | 50 ms |

### Python (inpainting example)

```python
plan = {
    "chunks": [
        {"song_id": song_id, "range": {"start_ms": 0, "end_ms": 30000}},
        {
            "text": "[Chorus]\nWe're rising up tonight",
            "duration_ms": 30000,
            "positive_styles": ["bigger drums", "layered vocals", "anthemic"],
            "negative_styles": ["sparse"],
            "context_adherence": "high",
        },
    ]
}

audio = client.music.compose(composition_plan=plan, model_id="music_v2_5")
```

## Error Handling

### bad_prompt

Occurs when the prompt references copyrighted material (specific artists, bands, or copyrighted lyrics). The error response includes a `prompt_suggestion` with alternative phrasing and may include `request_id`.

### bad_composition_plan

Returned when a composition plan contains disallowed styles. Includes a `composition_plan_suggestion` with corrected styles. No suggestion is provided for harmful content.

### Common HTTP Errors

| Code | Meaning |
|------|---------|
| 401 | Invalid API key |
| 422 | Invalid parameters |
| 429 | Rate limit exceeded |

### Content and ownership

- Prompts cannot reference specific artists, bands, or copyrighted lyrics.
- Upload and finetune training audio are inspected for copyright; charges may still apply when infringement is detected.
- Commercial usage and feature access depend on your ElevenLabs plan; confirm current terms on [elevenlabs.io](https://elevenlabs.io) rather than assuming enterprise-only access for a specific endpoint.
