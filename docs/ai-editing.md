# How the AI edits a song

This page follows a chat message until a track has changed. For the parts of the app, see [How Composer works](how-composer-works.md). For which AI services Composer uses and what they receive, see [Composer's AI services](ai-services.md).

## The short version

The model never touches the song. It gets a description of the song and a list of tools, and answers with the tools it wants to use. The app runs them, as the same edits you could make by hand, and tells the model what happened.

```mermaid
sequenceDiagram
  actor You
  participant Window as Window (has the song)
  participant Main as Main process
  participant Model as Chat model
  You->>Window: "Make the drums louder"
  Window->>Main: Messages and a description of the song
  Main->>Model: Instructions, tools, messages, song
  Model-->>Window: Use mixTracks on the drums
  Window->>Window: Edit the song, measure the mix
  Window->>Main: The result and a new description
  Main->>Model: The next step
  Model-->>You: "The drums are 3 dB louder."
```

One request often takes several rounds like this, until the model has nothing left to do.

## 1. Describing the song

A model can't open a project file, so [`context.ts`](../apps/desktop/src/renderer/lib/agent/context.ts) writes a summary: tempo, key, sections, tracks, devices, what you selected and some of the notes. Its size is limited, so a long song isn't sent whole. It has no audio.

If the model needs more, it asks with a tool. `getMidiNotes` reads notes. `analyzeAudio` finds things such as tempo and key on your computer. `listenToAudio` sends sound to a model that can hear, which costs money.

Each round gets a new summary, so the model always sees the song as it is now.

## 2. Asking the model

[`buildChatStep`](../packages/assistant/src/chat-step.ts) puts together the instructions, the tools, the conversation and the summary. Tools that can't help are left out, such as those for plugins when none are installed.

There are two ways to the model, and both use that function:

- **With your own API key,** the main process sends the request to the provider.
- **With credits,** it sends the conversation to Composer's server, which asks the model and counts the cost.

## 3. Running a tool

A tool has two halves:

- **What the model sees:** its name, description and inputs, in [`agent-tools.ts`](../packages/assistant/src/agent-tools.ts).
- **What it does:** a function in [`renderer/lib/agent`](../apps/desktop/src/renderer/lib/agent), called by `executeChatTool` in [`chat-tools.ts`](../apps/desktop/src/renderer/lib/agent/chat-tools.ts).

The function reads the current song, checks that the change is possible, and dispatches a `StoreAction`, as a button in the editor would. If something is wrong, such as a locked track, it changes nothing and says why, so the model can try another way.

Only one tool runs at a time, so each sees what the one before it did.

### Undo

You can undo each edit. Switching a clip to another take is the exception: it counts as listening, so you switch back by hand. New notes and new audio are first collected while the model works, and become one undo step when it finishes, or earlier if another kind of edit has to come after them. The code calls this a [preview](../packages/song/README.md#preview-a-change). You can also go back to how the song was before a request. Under a reply, **Restore a track** does that for only one of the tracks it changed, as one undo step. It uses the copy of the song saved before the request, and it isn't possible once the song's bars have been rearranged.

### Checking the result

A model can't hear what it did. After a change to the mix or a plugin, the tool renders the sound before and after, and returns measurements such as loudness. The model can use them to notice that a change was too much, or did nothing. If the sound can't be measured, a mix change stays in the song, and the tool tells the model not to say how it sounds. A plugin change is measured before it goes into the song, so it is dropped.

## Making new audio

Tools such as `generateAudio` ask a music model. The main process sends the request through [`packages/ai-music`](../packages/ai-music/README.md) and saves the file in the project. The window then lines it up with the beat and adds it as a clip.

## Other AI apps

Apps such as Claude Code and Cursor can use the same tools through a [local MCP server](ai-services.md#mcp-server). A call takes this way:

```mermaid
flowchart LR
  app["Other AI app"] --> server["editor-mcp-server.ts<br/>on this computer only"]
  server --> approval["user-approval.ts<br/>asks before too much is spent"]
  approval --> window["executeChatTool<br/>in the window"]
```

From there on it is the same code as for the chat, so a tool added for one works in the other.

## Limits

Text in a song may come from someone else, and could try to give the model orders. A few rules hold whatever the model reads:

- Names, lyrics and other text from songs and plugins are marked as quotes.
- The number of paid requests is limited. After that, paid tools refuse to run until you write again or let the reply continue.
- The chat can't use a Splice credit in the same turn in which it brings it up. It has to wait for your next message.
- Once you have entered an API key, it stays in the main process. The model never gets it.

These limits are in code, because a model can be talked out of its instructions. But in the chat, the code only checks that you did something, not that you agreed. That is up to the model to judge. For other AI apps, Composer asks you in its own window instead, and the call waits for your answer.

## Adding a tool

1. Describe it in [`agent-tools.ts`](../packages/assistant/src/agent-tools.ts).
2. Write what it does in [`renderer/lib/agent`](../apps/desktop/src/renderer/lib/agent), and call it from `executeChatTool`.
3. Give it a label for the chat in [`tool-labels.ts`](../apps/desktop/src/renderer/lib/agent/tool-labels.ts).
4. If it costs money, add it to [`paid-calls.ts`](../apps/desktop/src/shared/paid-calls.ts).

If a person could make the same edit by hand, use the same `StoreAction` for both. The [assistant package](../packages/assistant/README.md) has the rest of the rules.
