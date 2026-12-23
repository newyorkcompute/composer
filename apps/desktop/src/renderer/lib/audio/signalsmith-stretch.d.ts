declare module "signalsmith-stretch" {
  interface StretchNode extends AudioWorkletNode {
    addBuffers(channels: Float32Array[]): Promise<number>;
    schedule(change: {
      output: number;
      active: boolean;
      input: number;
      rate: number;
      semitones: number;
    }): Promise<unknown>;
  }

  const SignalsmithStretch: {
    (
      context: BaseAudioContext,
      options?: AudioWorkletNodeOptions,
    ): Promise<StretchNode>;
    moduleUrl?: string;
  };
  export default SignalsmithStretch;
}

declare module "signalsmith-stretch?url" {
  const url: string;
  export default url;
}
