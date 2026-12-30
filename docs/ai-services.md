# AI services

Add keys under **Settings → API keys**. They are encrypted with a key that your operating system keeps, and saved keys are never sent back to the editor window. In development, you can copy `.env.example` to `.env` instead.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/api-keys-light.png" />
  <img src="assets/screenshots/api-keys-dark.png" alt="The API keys page in Settings, with a row each for OpenAI, Anthropic, Google and ElevenLabs" width="720" />
</picture>

## Chat

### Your ChatGPT plan

For now this is only in Composer Dev, which you get by running Composer from source.

With ChatGPT Plus or Pro you can use GPT in chat without an API key. Press **Continue with ChatGPT** in the chat or under **Settings → API keys** and allow Composer to use your plan. This is [OpenAI's own sign-in](https://developers.openai.com/siwc/token-sharing-open-source) for open-source apps: Composer never sees your password or your ChatGPT conversations.

- Chat then counts toward your plan's Work and Codex usage. **Manage usage** opens ChatGPT's settings, where you can give Composer a weekly limit.
- The model menu lists the plan's models apart from those that a key or Composer credits pay for. A model of your plan is only ever paid for by the plan, even after you sign out of ChatGPT or the plan runs out. The other models use your Composer credits while those are picked under **Pay with**, and your saved keys once you sign out of Composer. If OpenAI takes away a model you picked, chat uses another one on the same plan.
- The plan covers chat only. Dictation, listening and music still need a key or credits.
- It is separate from your Composer account, which holds your credits. You can be signed in to both, for example to chat on the plan and make music with credits.
- Your messages, pictures and a description of the song go straight to OpenAI. Composer keeps your email address and the sign-in on your computer, encrypted, and signing out ends it at OpenAI too.

### Models

One menu in the message box picks the chat model and the music service. It lists the chat models of your ChatGPT plan and of each service that has a key, and you can switch in the middle of a conversation. Until you pick one, Composer uses your ChatGPT plan if you signed in, or else GPT-6.2 Sol, Gemini 4 Neon or Claude Opus 5.6, the first of these that has a key.

Listening to your audio always uses Gemini, whichever chat model you pick, and includes vocals. Gemini can mishear, and does not notice wrong notes or bad timing.

### Dictation

The microphone in the message box turns up to five minutes of speech into text, for you to check before you send it. OpenAI (`gpt-transcribe`) or Gemini (`gemini-transcribe-1`) does this, whichever answers the chat. Claude can't, so with a Claude model Composer uses one of those two if it has a key. With Composer credits, OpenAI always does it, and you need no key.

The recording is uploaded when you press the check mark, along with the names of your tracks so that they are spelled right. Cancel uploads nothing, and neither does a recording without sound. Both services charge less than one cent a minute. With credits, the recording goes through Composer's server, which doesn't keep it, and two minutes take about one credit.

## Music

Until you pick one, Composer uses the first of Lyria, ElevenLabs and ACE Music that has a key. If the one you picked can't do a job, such as adding a layer with ElevenLabs, Composer uses another one that has a key. Each finished step in chat says which service made it, with the price where it is published.

| | Google Lyria | ElevenLabs | ACE Music |
| --- | --- | --- | --- |
| Songs, with your own lyrics if you like | Up to 5 minutes | Up to 10 minutes | Up to 6 minutes |
| Add a layer that fits | Yes | No | No |
| Sing over your track | Yes | No | No |
| Edit selected bars | Yes | Yes, 3 seconds or more | No |
| Make a song longer, or add an intro or section | Yes, up to 5 minutes in all | Yes, 3 seconds or more | No |
| Use a clip as a reference | Yes | Yes | No |
| Separate guitar and piano stems | No | Yes | No |
| Composition plans, up to 10 minutes | No | Yes | No |
| Sound Profiles | No | Yes | No |
| List price | $0.10 per request | $0.15 per minute of music | $0.15 per song |

Everything the chat makes or changes lands right on the timeline, with undo. A new intro or section moves everything after it later, on every track, unless there are enough empty bars for it. Stems get their own tracks, and the original clip is muted.

### ACE Music

Composer uses ACE Music v1.1 Preview. Get a key and prepaid credit from the [ACE Music developer console](https://acemusic.ai/developer/); a subscription on its website doesn't count. Composer credits don't cover it.

- It only sings words that it is given, so the chat writes lyrics when you have none.
- It follows the tempo and key loosely.
- It makes one song at a time on most accounts, so a second one waits for the first.
- It can build music around your song's chords and the tune on a MIDI track. Ask for that in the chat. It follows them loosely, not note for note.
- A song that you stop is still charged, because ACE Music can't cancel one. A song that fails is free.

### Splitting stems

Composer splits a clip into drums, bass, vocals and everything else on your own computer, or into just the vocals and the rest. This is free, needs no key and uploads nothing. Press **Separate stems** in the audio editor, or ask the chat.

The first time, Composer downloads the model, [HTDemucs](https://huggingface.co/monteslu/htdemucs-web-onnx) (126 MB), and keeps it. It runs on the graphics card. Without one that it can use, it still works, but takes several times as long as the song. A file can be up to 6 minutes long. For longer ones, and for guitar and piano on their own tracks, ask the chat to use ElevenLabs, which costs money.

## Uploads and cost

- Asking the chat to add to, change or listen to your song can send that audio to Google or ElevenLabs. It starts right away, without asking first. Dictation uploads your speech when you finish it.
- Generating from a prompt costs money too. Google charges $0.10 for each Lyria request, however short the part, and a layer takes two.
- Tracks named as vocals are left out of layer uploads, because Lyria rejects vocals.
- A Lyria song with vocals can be edited again and again, as long as Google keeps its editing session: 55 days at most, 1 day on the free plan. Parts of 30 seconds or less from before Composer used Lyria 4 for them have no session, so with vocals they can only be made again as a new take.

## Custom OpenAI endpoints

You can set a different base URL and model for OpenAI in Settings. The model menu then lists only that model for OpenAI. The endpoint receives your API key, so it must use HTTPS unless it runs on your own computer.

## MCP server

While Composer is open, other AI apps on your computer can control the project with the same tools as chat. This needs no API key. Copy the client configuration from **Settings → MCP server**, and copy it again if the port changes.

There is no password, so any program on your computer can connect, including to the paid tools.
