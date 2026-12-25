/** A zip file of a few files, not packed smaller: the pictures in a Word file
 *  already are, and the rest is short. */

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(data: Uint8Array): number {
  let c = ~0;
  for (const byte of data) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array | string;
}

export function zip(entries: ZipEntry[]): Uint8Array<ArrayBuffer> {
  const encode = new TextEncoder();
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  /** Numbers of two or four bytes, lowest first, and then the name. */
  const record = (fields: [size: 2 | 4, value: number][], name: Uint8Array) => {
    const head = fields.reduce((n, [size]) => n + size, 0);
    const out = new Uint8Array(head + name.length);
    const view = new DataView(out.buffer);
    let i = 0;
    for (const [size, value] of fields) {
      if (size === 2) view.setUint16(i, value, true);
      else view.setUint32(i, value, true);
      i += size;
    }
    out.set(name, head);
    return out;
  };
  for (const e of entries) {
    const name = encode.encode(e.name);
    const data = typeof e.data === "string" ? encode.encode(e.data) : e.data;
    // Version, UTF-8 names, not packed, and 1 January 1980, the first day there is.
    const about: [2 | 4, number][] = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const local = record([[4, 0x04034b50], ...about], name);
    index.push(record([[4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]], name));
    parts.push(local, data);
    at += local.length + data.length;
  }
  const size = index.reduce((n, p) => n + p.length, 0);
  const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, entries.length], [2, entries.length], [4, size], [4, at], [2, 0]], new Uint8Array());
  const out = new Uint8Array(at + size + end.length);
  let i = 0;
  for (const p of [...parts, ...index, end]) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}
