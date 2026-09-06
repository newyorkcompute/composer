import {
  AUDIO_ANALYSIS_ALGORITHM_VERSION,
  analyzedCoverageSchema,
  audioAnalysisResultSchema,
  audioSourceRangeSchema,
  type AudioAnalysisResult,
} from "@composer/desktop/shared/audio-analysis-schema";

export type AudioAnalysisWorkerRequest = {
  id: number;
  channelBuffers: ArrayBuffer[];
  channelLengths: number[];
  sampleRate: number;
  sourceRange: {
    startSeconds: number;
    endSeconds: number;
    durationSeconds: number;
  };
  analyzedCoverage: AudioAnalysisResult["analyzedCoverage"];
  channelCount: number;
  landmarkOffsetSeconds: number;
};

export type AudioAnalysisWorkerSuccess = {
  id: number;
  ok: true;
  result: AudioAnalysisResult;
};

export type AudioAnalysisWorkerFailure = {
  id: number;
  ok: false;
  error: string;
};

export type AudioAnalysisWorkerResponse =
  | AudioAnalysisWorkerSuccess
  | AudioAnalysisWorkerFailure;

const RANGE_TOLERANCE_SECONDS = 0.001;

function sourceRangesMatch(
  a: AudioAnalysisWorkerRequest["sourceRange"],
  b: AudioAnalysisWorkerRequest["sourceRange"],
): boolean {
  return (
    Math.abs(a.startSeconds - b.startSeconds) < RANGE_TOLERANCE_SECONDS &&
    Math.abs(a.endSeconds - b.endSeconds) < RANGE_TOLERANCE_SECONDS &&
    Math.abs(a.durationSeconds - b.durationSeconds) < RANGE_TOLERANCE_SECONDS
  );
}

function analyzedCoverageMatches(
  a: AudioAnalysisResult["analyzedCoverage"],
  b: AudioAnalysisResult["analyzedCoverage"],
): boolean {
  return (
    a.method === b.method &&
    Math.abs(a.requestedDurationSeconds - b.requestedDurationSeconds) <
      RANGE_TOLERANCE_SECONDS &&
    Math.abs(a.analyzedDurationSeconds - b.analyzedDurationSeconds) <
      RANGE_TOLERANCE_SECONDS &&
    a.limitation === b.limitation
  );
}

export function validateAnalysisWorkerRequest(request: AudioAnalysisWorkerRequest): void {
  if (!Number.isFinite(request.id) || request.id < 0) {
    throw new Error("Worker request id is invalid");
  }
  if (!Number.isFinite(request.sampleRate) || request.sampleRate <= 0) {
    throw new Error("Worker request sample rate is invalid");
  }
  if (!Number.isInteger(request.channelCount) || request.channelCount < 1) {
    throw new Error("Worker request channel count is invalid");
  }
  if (request.channelBuffers.length !== request.channelCount) {
    throw new Error("Worker request channel buffer count mismatch");
  }
  if (request.channelLengths.length !== request.channelCount) {
    throw new Error("Worker request channel length count mismatch");
  }
  for (let i = 0; i < request.channelCount; i += 1) {
    const length = request.channelLengths[i];
    const buffer = request.channelBuffers[i];
    if (length === undefined || length < 0) {
      throw new Error("Worker request channel length is invalid");
    }
    if (!buffer || buffer.byteLength < length * Float32Array.BYTES_PER_ELEMENT) {
      throw new Error("Worker request channel buffer is too small");
    }
  }
  audioSourceRangeSchema.parse(request.sourceRange);
  analyzedCoverageSchema.parse(request.analyzedCoverage);
  if (!Number.isFinite(request.landmarkOffsetSeconds) || request.landmarkOffsetSeconds < 0) {
    throw new Error("Worker request landmark offset is invalid");
  }
}

export function validateWorkerResponseAgainstRequest(
  response: AudioAnalysisWorkerResponse,
  request: AudioAnalysisWorkerRequest,
): AudioAnalysisResult {
  if (response.id !== request.id) {
    throw new Error("Worker response id mismatch");
  }
  if (!response.ok) {
    throw new Error(response.error);
  }
  if (response.result.channels !== request.channelCount) {
    throw new Error("Worker response channel count mismatch");
  }
  if (response.result.sampleRate !== request.sampleRate) {
    throw new Error("Worker response sample rate mismatch");
  }
  if (response.result.algorithmVersion !== AUDIO_ANALYSIS_ALGORITHM_VERSION) {
    throw new Error("Worker response algorithm version mismatch");
  }
  if (!sourceRangesMatch(response.result.sourceRange, request.sourceRange)) {
    throw new Error("Worker response source range mismatch");
  }
  if (!analyzedCoverageMatches(response.result.analyzedCoverage, request.analyzedCoverage)) {
    throw new Error("Worker response analyzed coverage mismatch");
  }
  return audioAnalysisResultSchema.parse(response.result);
}

export function serializeAnalysisRequest(
  id: number,
  channelData: Float32Array[],
  sampleRate: number,
  sourceRange: AudioAnalysisWorkerRequest["sourceRange"],
  analyzedCoverage: AudioAnalysisWorkerRequest["analyzedCoverage"],
  channelCount: number,
  landmarkOffsetSeconds = sourceRange.startSeconds,
): { request: AudioAnalysisWorkerRequest; transferables: ArrayBuffer[] } {
  const channelBuffers: ArrayBuffer[] = [];
  const channelLengths: number[] = [];
  for (const channel of channelData) {
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    channelBuffers.push(copy.buffer);
    channelLengths.push(copy.length);
  }
  const request: AudioAnalysisWorkerRequest = {
    id,
    channelBuffers,
    channelLengths,
    sampleRate,
    sourceRange,
    analyzedCoverage,
    channelCount,
    landmarkOffsetSeconds,
  };
  validateAnalysisWorkerRequest(request);
  return {
    request,
    transferables: channelBuffers,
  };
}

export function deserializeChannelDataFromWorker(
  request: Pick<AudioAnalysisWorkerRequest, "channelBuffers" | "channelLengths">,
): Float32Array[] {
  return request.channelBuffers.map(
    (buffer, index) => new Float32Array(buffer, 0, request.channelLengths[index]!),
  );
}
