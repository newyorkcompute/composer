/** Conservative import size limits enforced in renderer and main process. */

/** Maximum bytes for a single dropped or imported file. */
export const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024;

/** Maximum total bytes across a multi-file drop/import batch. */
export const MAX_IMPORT_BATCH_BYTES = 100 * 1024 * 1024;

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
    throw new ImportSizeError("Import file is empty or invalid.");
  }
  if (byteLength > MAX_IMPORT_FILE_BYTES) {
    const label = fileName ? `"${fileName}"` : "File";
    throw new ImportSizeError(
      `${label} exceeds the ${formatMegabytes(MAX_IMPORT_FILE_BYTES)} per-file import limit.`,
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
        : "";
    throw new ImportSizeError(
      `${countLabel}exceed the ${formatMegabytes(MAX_IMPORT_BATCH_BYTES)} batch import limit.`,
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
      `${label} size does not match its declared length.`,
    );
  }
}

function formatMegabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
