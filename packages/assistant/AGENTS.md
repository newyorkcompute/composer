# Assistant package

`packages/assistant` holds the chat's instructions, tools, models and prices. It follows the same rules as [the AI music package](../ai-music/AGENTS.md), and makes no requests itself.

- The desktop app and the website's server both build their requests with `buildChatStep`, so change the chat here and not in one of them.
- Songs, samples, presets and plugins come from other people too, and a model reads their text. Put any such text in the project snapshot with `quoteSongText`, and an id with `formatSongId`, so that it can't pass for the user or for Composer.
- A chat that got long is summarized as a new message comes in (`chat-summary.ts`), by a small model of the same company. The summary is a part of the reply that follows, and the chat keeps its older messages for the person to read. Anything that looks at earlier messages to decide what a model gets, as `hasAskedForMidi` does, needs its answer kept in the summary.
- Instructions alone don't stop a model from being talked into something. A tool that can't be undone, or that costs money, also needs a limit in code, such as `MAX_PAID_CALLS`, or a Splice credit, which waits for the user's next message in the chat and for their click in Composer when another app asks.
- A tool needs its inputs in `agent-tools.ts` and the code that runs it in `apps/desktop/src/renderer/lib/agent`.
- Tests can't tell whether a model still picks the right edit. After a change to the instructions, the tools or what the model reads, ask the user whether to run `npx nx run desktop:check-chat`. It has GPT-6.2 Sol and Claude Opus 5.6 answer about 20 fixed requests with the `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` in the environment or `.env`, and stops at $3 (`CHAT_CHECK_LIMIT`). `CHAT_CHECK_MODELS=gpt-6.2-sol` runs one of them. Models vary, so read the printed chat of a failed request before you change anything for it.
