# @composer/assistant

What Composer's chat tells a model, and what it lets the model do. The desktop app uses it when people chat with their own API key, and the website's server when they use a Composer plan, so both behave the same. It is only for Composer.

| File | What is in it |
| --- | --- |
| `chat-step` | Builds one request: the instructions, the tools, and the chat with the project at its end |
| `chat-request` | The shape of that request as the app sends it, and its limits |
| `system-prompt`, `music-guidance` | The instructions |
| `agent-tools` | The tools. The app runs them, because it holds the song |
| `project-context-schema`, `format-project-context` | The summary of the project |
| `chat-models`, `chat-model-options`, `chat-prices` | The models on offer, how each is set up, and what it costs |
| `dictation` | The models that turn speech into text, what they cost, and the words they should know |

```ts
import { chatModelOptions } from "@composer/assistant/chat-model-options";
import { buildChatStep } from "@composer/assistant/chat-step";
import { streamText } from "ai";

const options = chatModelOptions("openai", "medium");
const result = streamText({
  model,
  providerOptions: options.providerOptions,
  ...(await buildChatStep({ messages, context }, options, musicProviders)),
});
```

It makes no requests itself, so its tests never reach a paid service.
