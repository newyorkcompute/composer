import { shell } from "electron";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Opens a web page. Servers send these addresses, and the system would start an app or open a file
 * for other kinds. Plain http is only for a server on this computer, as in development.
 */
export async function openInBrowser(address: string): Promise<void> {
  const url = URL.parse(address);
  const isWebPage =
    url?.protocol === "https:" || (url?.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!url || !isWebPage) throw new Error("That sign-in address is not a secure web page.");
  await shell.openExternal(url.href);
}
