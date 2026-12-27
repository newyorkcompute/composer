# Assistant package

`packages/assistant` holds the chat's instructions, tools, models and prices. It follows the same rules as [the AI music package](../ai-music/AGENTS.md), and makes no requests itself.

- The desktop app and the website's server both build their requests with `buildChatStep`, so change the chat here and not in one of them.
- A tool needs its inputs in `agent-tools.ts` and the code that runs it in `apps/desktop/src/renderer/lib/agent`.
