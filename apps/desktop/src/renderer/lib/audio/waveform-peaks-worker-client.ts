import {
  generateWaveformPeaksAsync,
  type GenerateWaveformPeaksOptions,
  type WaveformPeaks,
} from "./waveform-peaks";
import {
  deserializePeaksFromWorker,
  type WaveformPeaksWorkerRequest,
  type WaveformPeaksWorkerResponse,
} from "./waveform-peaks-worker-protocol";

type PendingRequest = {
  resolve: (peaks: WaveformPeaks) => void;
  reject: (error: Error) => void;
  shouldAbort?: () => boolean;
};

function copyChannelBuffers(channelData: Float32Array[]): {
  buffers: ArrayBuffer[];
  lengths: number[];
} {
  const buffers: ArrayBuffer[] = [];
  const lengths: number[] = [];

  for (const channel of channelData) {
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    buffers.push(copy.buffer);
    lengths.push(copy.length);
  }

  return { buffers, lengths };
}

class WaveformPeaksWorkerClient {
  private worker: Worker | null = null;
  private nextRequestId = 0;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly queue: Array<{
    request: WaveformPeaksWorkerRequest;
    transferables: ArrayBuffer[];
    pending: PendingRequest;
  }> = [];
  private processing = false;

  constructor() {
    if (typeof Worker === "undefined") {
      return;
    }

    try {
      this.worker = new Worker(new URL("./waveform-peaks.worker.ts", import.meta.url), {
        type: "module",
      });
      this.worker.onmessage = (event: MessageEvent<WaveformPeaksWorkerResponse>) => {
        this.handleMessage(event.data);
      };
      this.worker.onerror = (event) => {
        const error = new Error(event.message || "Waveform peaks worker failed");
        for (const [id, pending] of this.pending) {
          pending.reject(error);
          this.pending.delete(id);
        }
        this.queue.length = 0;
        this.processing = false;
        this.worker?.terminate();
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  get isAvailable(): boolean {
    return this.worker !== null;
  }

  async generate(
    channelData: Float32Array[],
    sampleRate: number,
    options?: GenerateWaveformPeaksOptions,
  ): Promise<WaveformPeaks> {
    if (!this.worker) {
      return generateWaveformPeaksAsync(channelData, sampleRate, options);
    }

    if (options?.shouldAbort?.()) {
      throw new Error("Peak generation aborted");
    }

    const { buffers, lengths } = copyChannelBuffers(channelData);
    const id = this.nextRequestId;
    this.nextRequestId += 1;

    const request: WaveformPeaksWorkerRequest = {
      id,
      channelBuffers: buffers,
      channelLengths: lengths,
      sampleRate,
    };

    return new Promise<WaveformPeaks>((resolve, reject) => {
      const pending: PendingRequest = {
        resolve,
        reject,
        shouldAbort: options?.shouldAbort,
      };
      this.pending.set(id, pending);
      this.queue.push({ request, transferables: buffers, pending });
      void this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.processing || !this.worker) return;

    const next = this.queue.shift();
    if (!next) return;

    this.processing = true;
    const { request, transferables, pending } = next;

    if (pending.shouldAbort?.()) {
      this.pending.delete(request.id);
      this.processing = false;
      pending.reject(new Error("Peak generation aborted"));
      void this.processQueue();
      return;
    }

    this.worker.postMessage(request, transferables);
  }

  private handleMessage(response: WaveformPeaksWorkerResponse): void {
    const pending = this.pending.get(response.id);
    if (!pending) {
      this.finishCurrentJob();
      return;
    }

    this.pending.delete(response.id);

    if (pending.shouldAbort?.()) {
      pending.reject(new Error("Peak generation aborted"));
      this.finishCurrentJob();
      return;
    }

    if (!response.ok) {
      pending.reject(new Error(response.error));
      this.finishCurrentJob();
      return;
    }

    pending.resolve(deserializePeaksFromWorker(response));
    this.finishCurrentJob();
  }

  private finishCurrentJob(): void {
    this.processing = false;
    void this.processQueue();
  }
}

let sharedClient: WaveformPeaksWorkerClient | null = null;

function getSharedClient(): WaveformPeaksWorkerClient {
  if (!sharedClient) {
    sharedClient = new WaveformPeaksWorkerClient();
  }
  return sharedClient;
}

export async function generateWaveformPeaksWithWorker(
  channelData: Float32Array[],
  sampleRate: number,
  options?: GenerateWaveformPeaksOptions,
): Promise<WaveformPeaks> {
  return getSharedClient().generate(channelData, sampleRate, options);
}

export function isWaveformPeaksWorkerAvailable(): boolean {
  return getSharedClient().isAvailable;
}

/** @internal Test hook to reset the shared worker client. */
export function resetWaveformPeaksWorkerClientForTests(): void {
  sharedClient = null;
}
