# Cloud package

`packages/cloud` is what the desktop app and our server say to each other when someone pays with credits. The server's side is in `apps/web/lib/ai`.

- People don't update the app at the same moment as we deploy the server. New fields in a request have to be optional, and nothing in a reply can go away.
- The server only takes jobs that Composer has, such as "extend this song". Never let it pass on a prompt or a request as it came, because our keys pay for it.
