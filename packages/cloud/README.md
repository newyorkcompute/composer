# @composer/cloud

How the desktop app and [Composer's server](../../apps/web/README.md#set-up-ai) talk to each other when someone pays for AI with credits. It is only for Composer.

| File | What is in it |
| --- | --- |
| `cloud-client` | The app's side: chat, dictation, Lyria and the credit balance |
| `chat-contract`, `dictation-contract`, `music-contract` | What the app may ask for. The server checks every request against them |
| `music-reply` | How a song comes back. It keeps the connection busy while Lyria works |
| `error-report`, `error-text` | How the app and the website describe an error to PostHog, without private text |
| `credits` | The balance. One credit is one cent of what AI costs us |

```ts
import { CloudClient } from "@composer/cloud/cloud-client";

const cloud = new CloudClient({ baseUrl: "https://composer.example", getAccessToken });
const song = await cloud.lyria().generate({ requestId, prompt: "Warm jazz", musicLengthMs: 60_000 });
```

`lyria()` gives the same functions as `directLyria` in [`ai-music`](../ai-music/README.md), which asks Google with the user's own key. When the server says no, the client throws its message, which is written for the user.
