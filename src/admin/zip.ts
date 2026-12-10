import { crc32 } from "node:zlib";

/**
 * A ZIP archive written as a web stream, pulled one entry at a time: the
 * next entry is asked for only once the reader has taken the last, so a slow
 * download holds back the work (and memory holds about one file), and a
 * cancelled one stops it. Entries are stored, not compressed: the big ones
 * (photos, video) are compressed already. Names are UTF-8. ZIP64 records are
 * added where sizes or offsets pass 4 GiB, or entries pass 65,535.
 */

export type ZipEntry = { name: string; bytes: Uint8Array };

const LIMIT_32 = 0xffffffff;
const LIMIT_16 = 0xffff;
/** General purpose flag 11: the name is UTF-8. */
const UTF8 = 0x0800;
const VERSION = 20;
const VERSION_ZIP64 = 45;

type Written = { name: Buffer; crc: number; size: number; offset: number; time: number; date: number };

/** MS-DOS time and date fields, as ZIP stores them (local time is not knowable here: UTC). */
function dosDateTime(at: Date) {
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2);
  const date = ((Math.max(at.getUTCFullYear(), 1980) - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate();
  return { time, date };
}

function zip64Extra(values: number[]) {
  const extra = Buffer.alloc(4 + values.length * 8);
  extra.writeUInt16LE(0x0001, 0);
  extra.writeUInt16LE(values.length * 8, 2);
  values.forEach((value, i) => extra.writeBigUInt64LE(BigInt(value), 4 + i * 8));
  return extra;
}

function localHeader(entry: Written) {
  const big = entry.size >= LIMIT_32;
  const extra = big ? zip64Extra([entry.size, entry.size]) : Buffer.alloc(0);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(big ? VERSION_ZIP64 : VERSION, 4);
  header.writeUInt16LE(UTF8, 6);
  header.writeUInt16LE(0, 8); // stored
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(big ? LIMIT_32 : entry.size, 18);
  header.writeUInt32LE(big ? LIMIT_32 : entry.size, 22);
  header.writeUInt16LE(entry.name.length, 26);
  header.writeUInt16LE(extra.length, 28);
  return Buffer.concat([header, entry.name, extra]);
}

function centralHeader(entry: Written) {
  const bigSize = entry.size >= LIMIT_32;
  const bigOffset = entry.offset >= LIMIT_32;
  const values = [...(bigSize ? [entry.size, entry.size] : []), ...(bigOffset ? [entry.offset] : [])];
  const extra = values.length > 0 ? zip64Extra(values) : Buffer.alloc(0);
  const version = values.length > 0 ? VERSION_ZIP64 : VERSION;
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(version, 4);
  header.writeUInt16LE(version, 6);
  header.writeUInt16LE(UTF8, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(bigSize ? LIMIT_32 : entry.size, 20);
  header.writeUInt32LE(bigSize ? LIMIT_32 : entry.size, 24);
  header.writeUInt16LE(entry.name.length, 28);
  header.writeUInt16LE(extra.length, 30);
  // Comment length, disk, attributes: all zero.
  header.writeUInt32LE(bigOffset ? LIMIT_32 : entry.offset, 42);
  return Buffer.concat([header, entry.name, extra]);
}

function endRecords(count: number, directoryOffset: number, directorySize: number) {
  const parts: Buffer[] = [];
  const zip64 = count >= LIMIT_16 || directoryOffset >= LIMIT_32 || directorySize >= LIMIT_32;
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeUInt16LE(VERSION_ZIP64, 12);
    record.writeUInt16LE(VERSION_ZIP64, 14);
    record.writeBigUInt64LE(BigInt(count), 24);
    record.writeBigUInt64LE(BigInt(count), 32);
    record.writeBigUInt64LE(BigInt(directorySize), 40);
    record.writeBigUInt64LE(BigInt(directoryOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(directoryOffset + directorySize), 8);
    locator.writeUInt32LE(1, 16);
    parts.push(record, locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? LIMIT_16 : count, 8);
  end.writeUInt16LE(zip64 ? LIMIT_16 : count, 10);
  end.writeUInt32LE(zip64 ? LIMIT_32 : directorySize, 12);
  end.writeUInt32LE(zip64 ? LIMIT_32 : directoryOffset, 16);
  parts.push(end);
  return Buffer.concat(parts);
}

/**
 * Stream a ZIP archive of the entries, asking the source for each only when
 * the reader wants more. Cancelling the stream ends the source (its
 * `finally` runs); a source error errors the stream.
 */
export function zipStream(entries: AsyncIterator<ZipEntry>, now = new Date()): ReadableStream<Uint8Array> {
  const { time, date } = dosDateTime(now);
  const written: Written[] = [];
  let offset = 0;
  let finished = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (finished) return;
        const next = await entries.next();
        if (next.done) {
          finished = true;
          const directory = Buffer.concat(written.map(centralHeader));
          controller.enqueue(Buffer.concat([directory, endRecords(written.length, offset, directory.length)]));
          controller.close();
          return;
        }
        const entry: Written = { name: Buffer.from(next.value.name, "utf8"), crc: crc32(next.value.bytes), size: next.value.bytes.byteLength, offset, time, date };
        const header = localHeader(entry);
        written.push(entry);
        offset += header.length + entry.size;
        controller.enqueue(header);
        controller.enqueue(next.value.bytes);
      },
      async cancel() {
        await entries.return?.();
      },
    },
    { highWaterMark: 1 },
  );
}
