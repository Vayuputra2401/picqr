/** A small QR encoder that keeps hold of what others throw away: which bits are filler, and where each one lands. */

export type Ecc = "L" | "M" | "Q" | "H";

const ECC_PER_BLOCK: Record<Ecc, number[]> = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
};
const BLOCKS: Record<Ecc, number[]> = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};
const FORMAT_BITS: Record<Ecc, number> = { L: 1, M: 0, Q: 3, H: 2 };

/** What a square is for. Everything above `Data` is fixed by the standard. */
export const Kind = { Data: 0, Finder: 1, Separator: 2, Timing: 3, Alignment: 4, Info: 5 } as const;

export interface Block { dataStart: number; dataLen: number; eccLen: number }

export interface Layout {
  version: number;
  ecc: Ecc;
  size: number;
  /** Kind of each square, row by row. */
  kind: Uint8Array;
  /** Colour of the squares the standard fixes, 1 = dark. Format squares are filled in per mask. */
  fixed: Uint8Array;
  blocks: Block[];
  dataCodewords: number;
  /** For each data square: which block it belongs to (-1 = spare square no codeword uses)... */
  block: Int16Array;
  /** ...and which bit of that block's codeword (data bits, then check bits). */
  bit: Int32Array;
}

// ---- GF(256) ----
const EXP = new Uint8Array(510);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function generator(degree: number): Uint8Array {
  const g = new Uint8Array(degree);
  g[degree - 1] = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) g[j] = mul(g[j], EXP[i]) ^ (j + 1 < degree ? g[j + 1] : 0);
  }
  return g;
}

export function checkBytes(data: Uint8Array, degree: number): Uint8Array {
  const g = generator(degree);
  const r = new Uint8Array(degree);
  for (const b of data) {
    const f = b ^ r[0];
    r.copyWithin(0, 1);
    r[degree - 1] = 0;
    for (let i = 0; i < degree; i++) r[i] ^= mul(g[i], f);
  }
  return r;
}

// ---- layout ----
function alignmentCentres(version: number): number[] {
  if (version === 1) return [];
  const n = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = version * 4 + 10; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

const layouts = new Map<string, Layout>();

export function layoutOf(version: number, ecc: Ecc): Layout {
  const key = version + ecc;
  const known = layouts.get(key);
  if (known) return known;

  const size = version * 4 + 17;
  const kind = new Uint8Array(size * size);
  const fixed = new Uint8Array(size * size);
  const set = (x: number, y: number, k: number, dark: boolean) => {
    kind[y * size + x] = k;
    fixed[y * size + x] = dark ? 1 : 0;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, Kind.Timing, i % 2 === 0);
    set(i, 6, Kind.Timing, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d === 4 ? Kind.Separator : Kind.Finder, d !== 2 && d !== 4);
    }
  }
  const at = alignmentCentres(version);
  const last = at.length - 1;
  at.forEach((cx, i) => at.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      set(cx + dx, cy + dy, Kind.Alignment, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }));
  for (const [x, y] of formatSquares(size).flat()) set(x, y, Kind.Info, false);
  set(8, size - 8, Kind.Info, true);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3), dark = ((bits >>> i) & 1) === 1;
      set(a, b, Kind.Info, dark);
      set(b, a, Kind.Info, dark);
    }
  }

  const nBlocks = BLOCKS[ecc][version - 1], eccLen = ECC_PER_BLOCK[ecc][version - 1];
  let free = 0;
  for (const k of kind) if (k === Kind.Data) free++;
  const total = free >> 3;
  const short = nBlocks - (total % nBlocks), shortLen = Math.floor(total / nBlocks) - eccLen;
  const blocks: Block[] = [];
  let start = 0;
  for (let i = 0; i < nBlocks; i++) {
    const dataLen = shortLen + (i < short ? 0 : 1);
    blocks.push({ dataStart: start, dataLen, eccLen });
    start += dataLen;
  }
  // Codewords go onto the grid interleaved: first byte of every block, second byte of every block...
  const order: [number, number][] = [];
  for (let b = 0; b <= shortLen; b++) blocks.forEach((bl, i) => b < bl.dataLen && order.push([i, b]));
  for (let b = 0; b < eccLen; b++) blocks.forEach((bl, i) => order.push([i, bl.dataLen + b]));

  const block = new Int16Array(size * size).fill(-1);
  const bit = new Int32Array(size * size).fill(-1);
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v, p = y * size + x;
      if (kind[p] !== Kind.Data) continue;
      if (n < total * 8) {
        const [bl, byte] = order[n >> 3];
        block[p] = bl;
        bit[p] = byte * 8 + (n & 7);
      }
      n++;
    }
  }
  const layout: Layout = { version, ecc, size, kind, fixed, blocks, dataCodewords: start, block, bit };
  layouts.set(key, layout);
  return layout;
}

/** The two copies of the 15 format squares, lowest bit first. */
function formatSquares(size: number): [number, number][][] {
  const a: [number, number][] = [], b: [number, number][] = [];
  for (let i = 0; i <= 5; i++) a.push([8, i]);
  a.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) a.push([14 - i, 8]);
  for (let i = 0; i < 8; i++) b.push([size - 1 - i, 8]);
  for (let i = 8; i < 15; i++) b.push([8, size - 15 + i]);
  return [a, b];
}

export const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// ---- message ----
const countBits = (version: number) => (version < 10 ? 8 : 16);

/** Bits the message itself needs, end marker included. Everything after is filler a reader never looks at. */
export const messageBits = (bytes: number, version: number) => 4 + countBits(version) + bytes * 8 + 4;

export const fits = (bytes: number, version: number, ecc: Ecc) =>
  messageBits(bytes, version) - 4 <= layoutOf(version, ecc).dataCodewords * 8;

/** The message as data codewords. `filler: "standard"` pads the way the standard suggests; "zero" leaves it blank. */
export function messageBytes(text: string, layout: Layout, filler: "standard" | "zero"): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  if (!fits(bytes.length, layout.version, layout.ecc)) throw new RangeError("The text is too long for this QR version.");
  const out = new Uint8Array(layout.dataCodewords);
  let n = 0;
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--, n++) if ((value >>> i) & 1) out[n >> 3] |= 0x80 >> (n & 7);
  };
  put(4, 4);
  put(bytes.length, countBits(layout.version));
  for (const b of bytes) put(b, 8);
  n = Math.min(n + 4, out.length * 8);
  if (filler === "standard") for (let i = (n + 7) >> 3, p = 0xec; i < out.length; i++, p ^= 0xec ^ 0x11) out[i] = p;
  return out;
}

/** Each block's full codeword: its data bytes, then its check bytes. */
export function codewords(data: Uint8Array, layout: Layout): Uint8Array[] {
  return layout.blocks.map((b) => {
    const d = data.subarray(b.dataStart, b.dataStart + b.dataLen);
    const out = new Uint8Array(b.dataLen + b.eccLen);
    out.set(d);
    out.set(checkBytes(d, b.eccLen), b.dataLen);
    return out;
  });
}

/** The finished grid, 1 = dark. */
export function gridOf(words: Uint8Array[], layout: Layout, mask: number): Uint8Array {
  const { size, kind, fixed, block, bit, ecc } = layout;
  const out = fixed.slice();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = y * size + x;
    if (kind[p] !== Kind.Data) continue;
    const v = block[p] < 0 ? 0 : (words[block[p]][bit[p] >> 3] >>> (7 - (bit[p] & 7))) & 1;
    out[p] = v ^ (MASKS[mask](x, y) ? 1 : 0);
  }
  const info = (FORMAT_BITS[ecc] << 3) | mask;
  let rem = info;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((info << 10) | rem) ^ 0x5412;
  for (const copy of formatSquares(size)) copy.forEach(([x, y], i) => (out[y * size + x] = (bits >>> i) & 1));
  return out;
}
