import { crc32 } from "node:zlib";
import yauzl from "yauzl";

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;

function writeUint32LE(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value, true);
}

function writeUint16LE(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

export function buildStoreOnlyZip(
  entries: readonly { name: string; data: Uint8Array; crcOverride?: number }[],
): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name);
    const crc = entry.crcOverride ?? (crc32(entry.data) >>> 0);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    writeUint32LE(localView, 0, LOCAL_FILE_HEADER_SIGNATURE);
    writeUint16LE(localView, 4, 20);
    writeUint16LE(localView, 6, 0);
    writeUint16LE(localView, 8, 0);
    writeUint16LE(localView, 10, 0);
    writeUint16LE(localView, 12, 0);
    writeUint32LE(localView, 14, crc);
    writeUint32LE(localView, 18, entry.data.byteLength);
    writeUint32LE(localView, 22, entry.data.byteLength);
    writeUint16LE(localView, 26, nameBytes.length);
    writeUint16LE(localView, 28, 0);
    localHeader.set(nameBytes, 30);
    localParts.push(localHeader, entry.data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    writeUint32LE(centralView, 0, CENTRAL_DIRECTORY_SIGNATURE);
    writeUint16LE(centralView, 4, 20);
    writeUint16LE(centralView, 6, 20);
    writeUint16LE(centralView, 8, 0);
    writeUint16LE(centralView, 10, 0);
    writeUint16LE(centralView, 12, 0);
    writeUint16LE(centralView, 14, 0);
    writeUint32LE(centralView, 16, crc);
    writeUint32LE(centralView, 20, entry.data.byteLength);
    writeUint32LE(centralView, 24, entry.data.byteLength);
    writeUint16LE(centralView, 28, nameBytes.length);
    writeUint16LE(centralView, 30, 0);
    writeUint16LE(centralView, 32, 0);
    writeUint16LE(centralView, 34, 0);
    writeUint16LE(centralView, 36, 0);
    writeUint32LE(centralView, 38, 0);
    writeUint32LE(centralView, 42, offset);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.byteLength + entry.data.byteLength;
  }

  const centralDirectorySize = centralParts.reduce(
    (sum, part) => sum + part.byteLength,
    0,
  );
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  writeUint32LE(endView, 0, END_OF_CENTRAL_DIRECTORY_SIGNATURE);
  writeUint16LE(endView, 4, 0);
  writeUint16LE(endView, 6, 0);
  writeUint16LE(endView, 8, entries.length);
  writeUint16LE(endView, 10, entries.length);
  writeUint32LE(endView, 12, centralDirectorySize);
  writeUint32LE(endView, 16, offset);
  writeUint16LE(endView, 20, 0);

  const totalSize =
    localParts.reduce((sum, part) => sum + part.byteLength, 0) +
    centralDirectorySize +
    endRecord.byteLength;
  const zip = new Uint8Array(totalSize);
  let writeOffset = 0;
  for (const part of [...localParts, ...centralParts, endRecord]) {
    zip.set(part, writeOffset);
    writeOffset += part.byteLength;
  }
  return zip;
}

export const MP3_FRAME_BYTES = Uint8Array.from([
  0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

export async function assertYauzlOpens(zipBytes: Uint8Array): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    yauzl.fromBuffer(Buffer.from(zipBytes), { lazyEntries: true }, (error, zipfile) => {
      if (error || !zipfile) {
        reject(error ?? new Error("missing zip"));
        return;
      }
      zipfile.close();
      resolve();
    });
  });
}
