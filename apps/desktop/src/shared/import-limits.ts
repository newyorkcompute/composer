/** Conservative import size limits enforced in renderer and main process. */

/**
 * Maximum bytes for a single dropped or imported file. Fits 48 kHz stereo WAV of
 * the longest song Lyria accepts (about 5 minutes), which its edits are saved as.
 */
export const MAX_IMPORT_FILE_BYTES = 64 * 1024 * 1024;

/** Maximum total bytes across a multi-file drop/import batch. */
export const MAX_IMPORT_BATCH_BYTES = 100 * 1024 * 1024;

/** Maximum bytes for a single WAV bounce export over IPC (~50 min stereo 44.1kHz 16-bit). */
export const MAX_EXPORT_WAV_BYTES = 500 * 1024 * 1024;

/** Maximum stems in a single batch export. */
export const MAX_EXPORT_STEM_COUNT = 64;

/** Maximum total bytes across a stem batch export. */
export const MAX_EXPORT_STEM_BATCH_BYTES = MAX_EXPORT_WAV_BYTES * MAX_EXPORT_STEM_COUNT;

export class ImportSizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportSizeError";
  }
}

export function assertImportFileSize(
  byteLength: number,
  fileName?: string,
): void {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    const label = fileName ? `"${fileName}"` : "Import file";
    throw new ImportSizeError(`${label} is empty or invalid. Export it again, then retry.`);
  }
  if (byteLength > MAX_IMPORT_FILE_BYTES) {
    const label = fileName ? `"${fileName}"` : "File";
    throw new ImportSizeError(
      `${label} exceeds the ${formatMegabytes(MAX_IMPORT_FILE_BYTES)} per-file import limit. Trim it or convert it to MP3, then try again.`,
    );
  }
}

export function assertImportBatchSize(
  totalBytes: number,
  fileCount?: number,
): void {
  if (totalBytes > MAX_IMPORT_BATCH_BYTES) {
    const countLabel =
      fileCount !== undefined && fileCount > 1
        ? `${fileCount} files `
        : "These files ";
    throw new ImportSizeError(
      `${countLabel}exceed the ${formatMegabytes(MAX_IMPORT_BATCH_BYTES)} batch import limit. Add fewer at a time.`,
    );
  }
}

export function sumFileSizes(files: readonly { size: number }[]): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}

export function assertDeclaredFileSizeMatches(
  declaredSize: number,
  actualBytes: number,
  fileName?: string,
): void {
  if (declaredSize !== actualBytes) {
    const label = fileName ? `"${fileName}"` : "File";
    throw new ImportSizeError(
      `${label} changed while it was being read. Try again.`,
    );
  }
}

export class ExportSizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExportSizeError";
  }
}

export function assertExportWavSize(byteLength: number): void {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    throw new ExportSizeError("WAV export is empty or invalid.");
  }
  if (byteLength > MAX_EXPORT_WAV_BYTES) {
    throw new ExportSizeError(
      `WAV export exceeds the ${formatMegabytes(MAX_EXPORT_WAV_BYTES)} size limit.`,
    );
  }
}

export function assertExportStemBatch(
  stems: readonly { fileName: string; data: Uint8Array }[],
): void {
  if (stems.length === 0) {
    throw new ExportSizeError("No stems to export.");
  }
  if (stems.length > MAX_EXPORT_STEM_COUNT) {
    throw new ExportSizeError(
      `Stem export exceeds the ${MAX_EXPORT_STEM_COUNT} file limit.`,
    );
  }
  let totalBytes = 0;
  for (const stem of stems) {
    assertExportWavSize(stem.data.byteLength);
    totalBytes += stem.data.byteLength;
  }
  if (totalBytes > MAX_EXPORT_STEM_BATCH_BYTES) {
    throw new ExportSizeError(
      `Stem batch exceeds the ${formatMegabytes(MAX_EXPORT_STEM_BATCH_BYTES)} size limit.`,
    );
  }
}

function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
