/** Sends one message to a worker, returns its one reply, and shuts it down. */
export function runWorker<Input, Output>(
  worker: Worker,
  input: Input,
  transfer: Transferable[],
): Promise<Output> {
  return new Promise<Output>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<Output>) => resolve(event.data);
    worker.onerror = (event) =>
      reject(new Error(event.message.replace(/^Uncaught \w*Error: /, "")));
    worker.postMessage(input, transfer);
  }).finally(() => worker.terminate());
}
