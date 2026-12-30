import { once } from "node:events";
import net from "node:net";

/**
 * Starts a proxy that takes every request and never answers. Returns the settings that make the
 * app's main process use it. A chat reply then stays open until a scene stops it, on a computer of
 * any speed, and nothing the audit does reaches an AI service.
 */
export async function startSilentProxy() {
  const server = net.createServer((socket) => {
    // Stopping the app cuts its open requests off.
    socket.on("error", () => {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // The audit's process ends when its work does.
  server.unref();
  return {
    NODE_USE_ENV_PROXY: "1",
    // Node reads the lowercase names first, so these win over a proxy the computer already uses.
    https_proxy: `http://127.0.0.1:${server.address().port}`,
    no_proxy: "localhost,127.0.0.1",
  };
}
