import { Kind, type Layout } from "./qr.ts";
import { luma, toned } from "./picture.ts";

export const BORDER = 4;

/**
 * How clearly every square must read once a camera has blurred it: its distance from the light around it, 0..255.
 * Quietest first. The engine takes the first one that scans everywhere. Below 40 a code reads in most frames but not all,
 * close up above all, so the list starts there.
 */
export const MARGINS = [40, 50, 62, 80, 255];

export type Rgb = [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A square's dot at strength 0..1. At 0 there is no dot: the picture already says the right thing. */
const dotOf = (s: number) => ({ radius: lerp(0.2, 0.5, s), dark: lerp(80, 12, s), light: lerp(185, 246, s), lean: Math.max(0, s - 0.5) * 1.5, on: Math.min(1, s * 6) });

function shade(l: number, dark: boolean, fx: number, fy: number, soft: number, s: number): number {
  if (s <= 0) return l;
  const v = dotOf(s);
  const leant = l + ((dark ? Math.min(l, 80) : Math.max(l, 175)) - l) * v.lean;
  const inDot = Math.max(0, Math.min(1, (v.radius - Math.hypot(fx, fy)) / soft + 0.5)) * v.on;
  return leant + ((dark ? Math.min(l, v.dark) : Math.max(l, v.light)) - leant) * inDot;
}

/** Squares drawn plain: the three corners, the last alignment mark, and the notes that say how to read the rest. */
function solid(layout: Layout, m: number): boolean {
  const { kind, size } = layout, k = kind[m], x = m % size, y = Math.floor(m / size);
  return k === Kind.Finder || k === Kind.Separator || k === Kind.Info || (k === Kind.Alignment && x > size - 10 && y > size - 10);
}

export const FINE = 4; // pixels per square while working out the dots

/**
 * Works out how strong each dot has to be. Draws the code small, blurs it as a camera would, looks at the middle of
 * every square, and turns up only the squares that would be misread. A few rounds settle it.
 */
export function strengths(tone: Float32Array, grid: Uint8Array, layout: Layout, margin: number): Float32Array {
  const { size } = layout, side = (size + BORDER * 2) * FINE;
  const base = new Float32Array(side * side).fill(255), s = new Float32Array(size * size);
  for (let y = 0; y < size * FINE; y++) for (let x = 0; x < size * FINE; x++) {
    base[(y + BORDER * FINE) * side + x + BORDER * FINE] = tone[y * size * FINE + x];
  }
  const now = base.slice();
  for (let round = 0; round < 7; round++) {
    for (let m = 0; m < size * size; m++) {
      const mx = m % size, my = Math.floor(m / size), dark = grid[m] === 1, whole = solid(layout, m);
      for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
        const p = ((my + BORDER) * FINE + j) * side + (mx + BORDER) * FINE + i;
        now[p] = whole ? (dark ? 20 : 255) : shade(base[p], dark, (i + 0.5) / FINE - 0.5, (j + 0.5) / FINE - 0.5, 0.25, s[m]);
      }
    }
    const near = blur(now, side, 0.42 * FINE), around = blur(near, side, 2.6 * FINE);
    let moved = false;
    for (let m = 0; m < size * size; m++) {
      if (solid(layout, m)) continue;
      const p = ((((m / size) | 0) + BORDER) * FINE + 2) * side + ((m % size) + BORDER) * FINE + 2;
      const here = (near[p] + near[p - 1] + near[p - side] + near[p - side - 1]) / 4;
      // Readers differ: some compare with the light nearby, some with the whole picture. Satisfy both.
      const away = grid[m] ? Math.min(around[p], around[p] / 2 + 64) - here : here - Math.max(around[p], around[p] / 2 + 64);
      if (away < margin && s[m] < 1) {
        s[m] = Math.min(1, s[m] + Math.max(0.04, (margin - away) / 260));
        moved = true;
      } else if (away > margin * 1.5 && s[m] > 0) s[m] = Math.max(0, s[m] - 0.05);
    }
    if (!moved) break;
  }
  return s;
}

function blur(src: Float32Array, side: number, sigma: number): Float32Array {
  // Two box passes each way are close enough to a bell curve here, and their cost does not grow with the width.
  const r = Math.max(1, Math.round((Math.sqrt(6 * sigma * sigma + 1) - 1) / 2)), k = 1 / (2 * r + 1);
  let a: Float32Array = src, b: Float32Array = new Float32Array(src.length);
  for (let n = 0; n < 4; n++) {
    // Each pass runs along the rows and writes columns, so doing it twice covers both directions.
    for (let l = 0; l < side; l++) {
      const o = l * side, first = a[o], last = a[o + side - 1];
      let sum = first * (r + 1);
      for (let i = 1; i <= r; i++) sum += a[o + i];
      for (let i = 0, w = l; i < side; i++, w += side) {
        b[w] = sum * k;
        sum += (i + r + 1 < side ? a[o + i + r + 1] : last) - (i - r >= 0 ? a[o + i - r] : first);
      }
    }
    const t = a === src ? new Float32Array(src.length) : a;
    a = b;
    b = t;
  }
  return a;
}

/** The picture itself, with solid corners and a dot wherever `strength` asks for one. */
export function drawPhoto(photo: Float32Array, grid: Uint8Array, layout: Layout, px: number, ink: Rgb, strength: Float32Array): Float32Array {
  const { size } = layout, side = (size + BORDER * 2) * px, inner = size * px;
  const out = new Float32Array(side * side * 3).fill(255), from = new Float32Array(3), to = new Float32Array(3);
  for (let y = 0; y < inner; y++) for (let x = 0; x < inner; x++) {
    const mx = Math.floor(x / px), my = Math.floor(y / px), m = my * size + mx, i = (y * inner + x) * 3;
    const o = ((y + BORDER * px) * side + x + BORDER * px) * 3, dark = grid[m] === 1;
    if (solid(layout, m)) {
      if (dark) out.set(ink, o);
      continue;
    }
    from[0] = photo[i]; from[1] = photo[i + 1]; from[2] = photo[i + 2];
    const l = luma(from[0], from[1], from[2]);
    toned(from, to, 0, l, shade(l, dark, (x + 0.5) / px - mx - 0.5, (y + 0.5) / px - my - 0.5, 1.2 / px, strength[m]));
    out.set(to, o);
  }
  return out;
}

/** A plain, sharp code in one ink with soft corners, and a picture on a white plate in the middle. */
export function drawLogo(grid: Uint8Array, layout: Layout, px: number, ink: Rgb, logo: { rgb: Float32Array; side: number } | null, plate: number): Float32Array {
  const { size } = layout, side = (size + BORDER * 2) * px;
  const out = new Float32Array(side * side * 3).fill(255);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && grid[y * size + x] === 1 && !covered(x, y, size, plate);
  for (let y = 0; y < size * px; y++) for (let x = 0; x < size * px; x++) {
    const mx = Math.floor(x / px), my = Math.floor(y / px);
    if (!on(mx, my)) continue;
    // Round a corner only where both neighbours beside it are empty, so runs of squares stay joined.
    const fx = (x + 0.5) / px - mx - 0.5, fy = (y + 0.5) / px - my - 0.5, sx = fx < 0 ? -1 : 1, sy = fy < 0 ? -1 : 1;
    if (!on(mx + sx, my) && !on(mx, my + sy) && Math.abs(fx) > 0.15 && Math.abs(fy) > 0.15 && Math.hypot(Math.abs(fx) - 0.15, Math.abs(fy) - 0.15) > 0.35) continue;
    out.set(ink, ((y + BORDER * px) * side + x + BORDER * px) * 3);
  }
  if (logo) {
    const at = Math.round((side - logo.side) / 2), r = logo.side * 0.14, h = logo.side / 2;
    for (let y = 0; y < logo.side; y++) for (let x = 0; x < logo.side; x++) {
      const qx = Math.max(0, Math.abs(x + 0.5 - h) - h + r), qy = Math.max(0, Math.abs(y + 0.5 - h) - h + r);
      const a = Math.max(0, Math.min(1, r - Math.hypot(qx, qy) + 0.5)), o = ((y + at) * side + x + at) * 3, i = (y * logo.side + x) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = logo.rgb[i + c] * a + 255 * (1 - a);
    }
  }
  return out;
}

/** Is this square under the plate? `plate` = its width in squares. */
export const covered = (x: number, y: number, size: number, plate: number) =>
  Math.abs(x - (size - 1) / 2) < plate / 2 && Math.abs(y - (size - 1) / 2) < plate / 2;
