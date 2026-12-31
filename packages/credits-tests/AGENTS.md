# Tests of the app and our server together

These run the desktop app's own request code against the website's own API routes, on credits. Only the AI companies, sign-in and the internet are stand-ins, so nothing is paid for. The app's tests and the server's tests can both pass while the two disagree.

- `chat.test.ts` has whole chats with every chat model, and `music.test.ts` has every music job and dictation. A new model is covered by itself. Add a new music job to `music-jobs.ts`.
- `ai-companies.ts` answers as Claude, GPT and Gemini do, and refuses what they refuse. When a company turns down a real request, add its rule there first.
- `released/` has what each released app sends. Our server has to go on accepting it, so never edit or delete a file because its test fails. [docs/releasing.md](../../docs/releasing.md) says when to record one.
