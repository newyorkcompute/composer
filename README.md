# Composer

Composer is an AI copilot for music production. It helps musicians and producers work faster in a browser-based studio by pairing a DAW-style editor with AI assistance for arrangement, sound design, and workflow tasks.

## Local setup

Prerequisites: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### OpenAI planner (optional)

The Composer panel can call a server-side intent planner when `OPENAI_API_KEY` is set. Copy `.env.example` to `.env` and add your key:

```bash
cp .env.example .env
```

Optional environment variables:

- `OPENAI_MODEL` — override the default model (`gpt-5.4-mini`)
- `OPENAI_BASE_URL` — custom API base URL for proxies or compatible providers

Without a configured key, Composer falls back to local keyword intent matching so the demo remains usable.

### Other commands

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm start
```
