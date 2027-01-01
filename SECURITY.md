# Security

Please don't open a public issue for a security problem. Report it privately with **Report a vulnerability** on the repository's [Security tab](https://github.com/newyorkcompute/composer/security).

Say what someone could do with the problem and how to reproduce it. Leave out real API keys.

Fixes go into `main` and the next version of the app. Older versions don't get them.

On a Mac, other programs that you run can read the API keys that Composer saved, without macOS asking. That is known, and lasts until Composer has an Apple certificate. [`mac-key-storage.ts`](apps/desktop/src/main/mac-key-storage.ts) explains why.

The [MCP server](docs/ai-services.md#mcp-server) has no password, so other programs on the same computer can use it, unless it is turned off in Settings. That is known too. A way for a website or another computer to reach it is a security problem, so please report that.
