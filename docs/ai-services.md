# AI services

Add keys under **Settings → API keys**. They are encrypted with a key that your operating system keeps, and saved keys are never sent back to the editor window. In development, you can copy `.env.example` to `.env.local` or `.env` instead.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshots/api-keys-light.png" />
  <img src="assets/screenshots/api-keys-dark.png" alt="The API keys page in Settings, with a row each for OpenAI, Anthropic, Google, ElevenLabs and ACE Music" width="720" />
</picture>

## Chat

One menu in the message box picks the chat model and the music service. It lists the chat models of each service that has a key and of your [ChatGPT plan](#chatgpt-plan), and you can switch in the middle of a conversation. Until you pick one, Composer uses GPT-6.2 Sol, Gemini 4 Neon or Claude Opus 5.6, the first of these that has a key, and without any key your ChatGPT plan. With Composer credits, it uses Claude Opus 5.6.

Listening to your audio uses Gemini, whichever chat model you pick, and includes vocals. Without a Gemini key it uses your ChatGPT plan, which names the instruments but not the chords. Both can mishear, and do not notice wrong notes or bad timing.

### ChatGPT plan

With a paid ChatGPT plan, you need no key. Press **Connect** next to **ChatGPT plan** under **Settings → API keys**, and chat, [music without singing](#chatgpt-sound), listening and dictation run on it. They count towards the limits of your plan, and cost nothing else.

Composer does this through [Codex](https://developers.openai.com/codex/app-server), OpenAI's own program, which has to be on your computer, in version 0.178 or newer, and signed in with your ChatGPT account. It comes with the ChatGPT app for Mac, or install it and run `codex login`. Composer never reads your login. It gives Codex a folder of its own with a link to it, so your own Codex settings, tools and chats stay out of your songs. There Codex can't run commands, change files or search the web. **Disconnect** removes the link, and you stay signed in to Codex.

While Composer credits pay, chat uses those instead.

### Dictation

The microphone in the message box turns up to five minutes of speech into text. Press Send or Enter to send your message as soon as the words are in, or the check mark to put them in the box and change them first. OpenAI (`gpt-transcribe`) or Gemini (`gemini-transcribe-1`) does this, whichever answers the chat. Claude can't, so with a Claude model Composer uses one of those two if it has a key. On your ChatGPT plan, GPT-6.3 Astra writes it down. With Composer credits, OpenAI always does it, and you need no key.

The recording is uploaded when you press either one, along with the names of your tracks so that they are spelled right. Cancel uploads nothing, and neither does a recording without sound. OpenAI and Gemini charge less than one cent a minute. With credits, the recording goes through Composer's server, which doesn't keep it, and two minutes take about one credit.

## Music

Until you pick one, Composer uses the first of Lyria, ElevenLabs, ACE Music and Mureka that has a key, and without any your ChatGPT plan. If the one you picked can't do a job, such as adding a layer with ElevenLabs, Composer uses another one that has a key. Each finished step in chat says which service made it, with the price where it is published.

| | Google Lyria | ElevenLabs | ACE Music | Mureka | ChatGPT Sound |
| --- | --- | --- | --- | --- | --- |
| Songs, with your own lyrics if you like | Up to 5 minutes | Up to 10 minutes | Up to 6 minutes | 2 to 5 minutes | Up to 3 minutes, without singing |
| Add a layer that fits | Yes | No | No | Yes, but no voices | No |
| Sing over your track | Yes | No | No | No | No |
| Edit selected bars | Yes | Yes, 3 seconds or more | No | No | No |
| Make a song longer, or add an intro or section | Yes, up to 5 minutes in all | Yes, 3 seconds or more | No | No | No |
| Use a clip as a reference | Yes | Yes | No | No | No |
| Separate guitar and piano stems | No | Yes | No | No | No |
| Composition plans, up to 10 minutes | No | Yes | No | No | No |
| Sound Profiles | No | Yes | No | No | No |
| List price | $0.10 per request | $0.15 per minute of music | $0.15 per song | $0.15 per song, $0.09 per layer | In your plan |

Everything the chat makes or changes lands right on the timeline, with undo. A new intro or section moves everything after it later, on every track, unless there are enough empty bars for it. Stems get their own tracks, and the original clip is muted.

### ACE Music

Composer uses ACE Music v1.1 Preview. Get a key and prepaid credit from the [ACE Music developer console](https://acemusic.ai/developer/); a subscription on its website doesn't count. Composer credits don't cover it.

- It only sings words that it is given, so the chat writes lyrics when you have none.
- It follows the tempo and key loosely.
- It makes one song at a time on most accounts, so a second one waits for the first.
- It can build music around your song's chords and the tune on a MIDI track. Ask for that in the chat. It follows them loosely, not note for note.
- A song that you stop is still charged, because ACE Music can't cancel one. A song that fails is free.

### Mureka

Composer uses Mureka V9.6 for songs and V8 for layers. Get a key and prepaid credit from the [Mureka API platform](https://platform.mureka.ai); a membership on Mureka's website doesn't count. Composer credits don't cover it.

- Songs are 2 to 5 minutes long. A shorter part is cut out of a longer piece, for the same price.
- The chat writes lyrics when you have none.
- A song follows the tempo and key loosely, and can't hear yours. A layer does hear it: drums, percussion, bass, guitar, keys, strings, synths, brass, woodwinds or effects that fit.
- When Google blocks a layer, Composer tries Mureka if you have a key for it and it writes that kind of instrument.
- It makes one song at a time on most accounts, so a second one waits for the first.
- A song that you stop is still charged, because Mureka can't cancel one.

### ChatGPT Sound

This is the sound generator of ChatGPT, and runs on your [ChatGPT plan](#chatgpt-plan). Composer credits don't cover it.

- It makes instrumental parts, sound effects and instrumental pieces of 3 seconds to 3 minutes.
- It can't sing. It can speak words that you give it, in a voice that you describe.
- It can't hear your song, but follows chords that are written out. The chat reads them from your song and passes them on, bar by bar.
- ChatGPT sometimes refuses a sound, and gives no reason.

### Splitting stems

Composer splits a clip into drums, bass, vocals and everything else on your own computer, or into just the vocals and the rest. This is free, needs no key and uploads nothing. Press **Separate stems** in the audio editor, or ask the chat.

The first time, Composer downloads the model, [HTDemucs](https://huggingface.co/monteslu/htdemucs-web-onnx) (126 MB), and keeps it. It runs on the graphics card. Without one that it can use, it still works, but takes several times as long as the song. A file can be up to 6 minutes long. For longer ones, and for guitar and piano on their own tracks, ask the chat to use ElevenLabs, which costs money.

## Uploads and cost

- Asking the chat to add to, change or listen to your song can send that audio to Google, OpenAI, ElevenLabs or Mureka. It starts right away, without asking first. Dictation uploads your speech when you finish it.
- Generating from a prompt costs money too. Google charges $0.10 for each Lyria request, however short the part, and a layer takes two. Mureka charges $0.09 for a layer.
- After 20 paid calls for one message, the chat stops and asks whether to go on.
- A chat that came with someone else’s song is shown, but the model doesn’t read it unless you let it. Composer can’t tell for chats from before it had this check, so it takes those in the songs that you had opened last as yours.
- Tracks named as vocals are left out of layer uploads, because Lyria rejects vocals.
- A Lyria song with vocals can be edited again and again, as long as Google keeps its editing session: 55 days at most, 1 day on the free plan. Parts of 30 seconds or less from before Composer used Lyria 4 for them have no session, so with vocals they can only be made again as a new take.

## Custom OpenAI endpoints

You can set a different base URL and model for OpenAI in Settings. The model menu then lists only that model for OpenAI. The endpoint receives your API key, so it must use HTTPS unless it runs on your own computer.

## MCP server

While Composer is open, other AI apps on your computer can control the project with the same tools as chat. This needs no API key. Copy the client configuration from **Settings → MCP server**, and copy it again if the port changes.

With several windows open, an app stays with the project of the window that was in front when it first used a tool. To move it to another window, connect it again. If its window closes, it can go on with the one in front, after it has looked at that project.

Composer asks you in its own window before another app uses a Splice credit, or makes more than 20 paid calls in an hour. After a no, it refuses more paid calls for 10 minutes.

There is no password, so any program on your computer can connect, including to the paid tools. To keep them all out, turn off **Let other apps use the open song** on the same page. Apps that are connected then lose their connection at once. It is on until you turn it off.
