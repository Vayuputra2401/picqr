/**
 * Bending a QR code towards a picture without changing what it says.
 *
 * A QR code bigger than its message is padded with filler that readers skip. The filler can be anything, and the check
 * bits follow from it by XOR alone, so the whole codeword is a linear function of the filler. With F filler bits we can
 * therefore choose the colour of any F independent squares, check squares included, and we choose the ones the picture
 * cares about most. (The idea is Russ Cox's "QArt"; he hides the freedom in the URL, we use the filler, so the link
 * stays exactly as given.)
 */
import { codewords, gridOf, Kind, MASKS, messageBits, messageBytes, checkBytes, type Layout } from "./qr.ts";

interface Row { pivot: number; bits: Uint32Array }

export interface Wish {
  /** What the picture would like each square to be, 1 = dark. */
  dark: Uint8Array;
  /** How much it cares. */
  weight: Float32Array;
}

export interface Fitted {
  grid: Uint8Array;
  mask: number;
  /** Share of the picture's wishes that came true, weighted by how much it cared. About 0.5 is a plain QR code. */
  match: number;
}

const get = (w: Uint32Array, i: number) => (w[i >>> 5] >>> (i & 31)) & 1;

/** For one block: rows that each flip exactly one chosen square, and never another chosen one. */
function reduce(layout: Layout, b: number, firstFree: number, ranked: number[]): Row[] {
  const { dataStart, dataLen, eccLen } = layout.blocks[b];
  const nBits = (dataLen + eccLen) * 8, words = (nBits + 31) >>> 5;
  const rows: Uint32Array[] = [];
  const unit = new Uint8Array(dataLen);
  for (let i = Math.max(0, firstFree - dataStart * 8); i < dataLen * 8; i++) {
    const row = new Uint32Array(words);
    row[i >>> 5] |= 1 << (i & 31);
    unit[i >> 3] = 0x80 >> (i & 7);
    checkBytes(unit.subarray(i >> 3), eccLen).forEach((v, k) => {
      for (let j = 0; j < 8; j++) if (v & (0x80 >> j)) { const at = (dataLen + k) * 8 + j; row[at >>> 5] |= 1 << (at & 31); }
    });
    unit[i >> 3] = 0;
    rows.push(row);
  }
  const done: Row[] = [];
  for (const at of ranked) {
    if (done.length === rows.length) break;
    const n = done.length;
    let p = n;
    while (p < rows.length && !get(rows[p], at)) p++;
    if (p === rows.length) continue; // already decided by the squares before it
    const row = rows[p];
    rows[p] = rows[n];
    rows[n] = row;
    for (let r = 0; r < rows.length; r++) {
      if (r !== n && get(rows[r], at)) { const t = rows[r]; for (let w = 0; w < words; w++) t[w] ^= row[w]; }
    }
    done.push({ pivot: at, bits: row });
  }
  return done;
}

/**
 * Prepares one picture for one size of code. The result can be used for any number of links, cheaply for equal lengths.
 * With `bend` off it only picks the mask that suits the picture best.
 * `next` takes the second-best mask, the third and so on: nearly as good a picture, arranged quite differently.
 */
export function fitter(layout: Layout, wish: Wish) {
  const { size, block, bit, kind } = layout;
  const cache = new Map<number, Row[][]>();
  const squares: number[][] = layout.blocks.map((b) => new Array((b.dataLen + b.eccLen) * 8));
  for (let p = 0; p < size * size; p++) if (block[p] >= 0) squares[block[p]][bit[p]] = p;
  const ranked = squares.map((sq) => sq.map((_, i) => i).sort((a, b) => wish.weight[sq[b]] - wish.weight[sq[a]]));

  return (text: string, bend = true, next = 0): Fitted => {
    const firstFree = messageBits(new TextEncoder().encode(text).length, layout.version);
    let rows = bend ? cache.get(firstFree) : layout.blocks.map(() => []);
    if (!rows) cache.set(firstFree, (rows = layout.blocks.map((_, b) => reduce(layout, b, firstFree, ranked[b]))));

    const base = codewords(messageBytes(text, layout, bend ? "zero" : "standard"), layout);
    const all8: Fitted[] = [];
    for (let mask = 0; mask < 8; mask++) {
      const words = base.map((w, b) => {
        const out = new Uint32Array((w.length * 8 + 31) >>> 5);
        for (let i = 0; i < w.length * 8; i++) if ((w[i >> 3] >>> (7 - (i & 7))) & 1) out[i >>> 5] |= 1 << (i & 31);
        for (const { pivot, bits } of rows[b]) {
          const p = squares[b][pivot];
          const want = wish.dark[p] ^ (MASKS[mask](p % size, Math.floor(p / size)) ? 1 : 0);
          if (get(out, pivot) !== want) for (let k = 0; k < out.length; k++) out[k] ^= bits[k];
        }
        const bytes = new Uint8Array(w.length);
        for (let i = 0; i < w.length * 8; i++) if (get(out, i)) bytes[i >> 3] |= 0x80 >> (i & 7);
        return bytes;
      });
      const grid = gridOf(words, layout, mask);
      let hit = 0, all = 0;
      for (let p = 0; p < grid.length; p++) if (kind[p] === Kind.Data) {
        all += wish.weight[p];
        if (grid[p] === wish.dark[p]) hit += wish.weight[p];
      }
      const match = all ? hit / all : 1;
      all8.push({ grid, mask, match });
    }
    return all8.sort((a, b) => b.match - a.match)[next];
  };
}
