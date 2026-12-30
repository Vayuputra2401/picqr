/** The picture left as it is, with one small dot in the middle of every square. */
import { Kind, type Layout } from "./qr.ts";
import { BORDER, type Rgb } from "./render.ts";

/** How wide a dot is, in squares, and how much of a dot is left where the picture already has its colour. */
export interface Touch { dot: number; faint: number }

/** Squares drawn whole: the three corners and the last alignment mark, each on its white edge. */
const whole = ({ kind, size }: Layout, x: number, y: number) => {
  const k = kind[y * size + x];
  return k === Kind.Finder || k === Kind.Separator || (k === Kind.Alignment && x > size - 10 && y > size - 10);
};

/** Dark and light far enough apart that a camera agrees, 0 = not at all, 1 = plainly. */
const agrees = (l: number, dark: boolean) => Math.max(0, Math.min(1, ((dark ? 128 - l : l - 128) - 24) / 56));

export function drawClear(photo: Float32Array, tone: Float32Array, grid: Uint8Array, layout: Layout, px: number, ink: Rgb, { dot, faint }: Touch): Float32Array {
  const { size, kind } = layout, side = (size + BORDER * 2) * px, inner = size * px;
  const out = new Float32Array(side * side * 3).fill(255);
  for (let y = 0; y < inner; y++) for (let x = 0; x < inner; x++) {
    const mx = Math.floor(x / px), my = Math.floor(y / px), m = my * size + mx, i = (y * inner + x) * 3;
    const o = ((y + BORDER * px) * side + x + BORDER * px) * 3, dark = grid[m] === 1;
    if (whole(layout, mx, my)) {
      if (dark) out.set(ink, o);
      continue;
    }
    // The squares that say how to read the rest are never faint.
    const note = kind[m] !== Kind.Data, wide = note ? Math.max(dot, 0.56) : dot, strong = note ? 1 : 1 - (1 - faint) * agrees(tone[m], dark);
    const far = Math.max(Math.abs((x + 0.5) / px - mx - 0.5), Math.abs((y + 0.5) / px - my - 0.5));
    const a = Math.max(0, Math.min(1, (wide / 2 - far) * px + 0.5)) * strong;
    for (let c = 0; c < 3; c++) out[o + c] = photo[i + c] + ((dark ? ink[c] : 255) - photo[i + c]) * a;
  }
  return out;
}
