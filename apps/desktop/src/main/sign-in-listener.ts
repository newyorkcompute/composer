import http from "node:http";

const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

const DONE_PAGE =
  "<!doctype html><meta charset=utf-8><title>Composer</title><p>You can close this tab and go back to Composer.</p>";

export interface SignInListener {
  redirectUrl: string;
  /** What the sign-in page sent back, which always has a `code`. */
  callback: Promise<URLSearchParams>;
  close: () => void;
}

/** Waits on this computer for the browser to come back from a service's sign-in page. */
export async function listenForSignIn({
  service,
  path,
  state,
  signal,
}: {
  /** Named in errors, such as "Splice". */
  service: string;
  path: string;
  /** Ignores an answer without it, which another program on this computer may have sent. */
  state?: string;
  signal: AbortSignal;
}): Promise<SignInListener> {
  const { promise: callback, resolve, reject } = Promise.withResolvers<URLSearchParams>();
  // The caller may give up before it waits for this.
  callback.catch(() => undefined);

  const server = http.createServer((request, response) => {
    // Null for a path such as `//`, which any program on this computer can ask for.
    const url = URL.parse(request.url ?? "/", "http://127.0.0.1");
    const answer = url?.searchParams;
    const isOurs = url?.pathname === path && (!state || answer?.get("state") === state);
    if (!isOurs || !answer || (!answer.get("code") && !answer.get("error"))) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, { "content-type": "text/html; charset=utf-8", connection: "close" })
      .end(DONE_PAGE);
    if (answer.get("code")) resolve(answer);
    else reject(new Error(`${service} did not sign you in. Try connecting again.`));
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });

  const timeout = setTimeout(
    () => reject(new Error(`Signing in to ${service} took too long. Try connecting again.`)),
    SIGN_IN_TIMEOUT_MS,
  );
  const cancel = () => reject(new Error(`Signing in to ${service} was cancelled.`));
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();

  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port for the sign-in.");
  return {
    redirectUrl: `http://127.0.0.1:${address.port}${path}`,
    callback,
    close: () => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      server.close();
    },
  };
}
