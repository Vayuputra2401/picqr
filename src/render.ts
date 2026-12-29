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

/** What the code is drawn with. "flow" melts neighbouring squares together; the others are one touch per square. */
export type Mark = "flow" | "dot" | "stroke" | "facet" | "leaf" | "dash" | "triangle";

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** How far inside the mark a point is, in squares; negative outside. (x, y) runs along and across the mark; `k` is its size. */
const INSIDE: Record<Exclude<Mark, "flow">, (x: number, y: number, k: number) => number> = {
  dot: (x, y, k) => 0.5 * k - Math.hypot(x, y),
  stroke: (x, y, k) => 0.4 * k - Math.hypot(Math.max(0, Math.abs(x) - 0.38 * k), y),
  facet: (x, y, k) => 0.52 * k - Math.max(Math.abs(x + y * 0.25), Math.abs(y)),
  leaf: (x, y, k) => 0.95 * k - Math.hypot(x, Math.abs(y) + 0.5 * k),
  dash: (x, y, k) => 0.34 * k - Math.hypot(Math.max(0, Math.abs(x) - 0.24 * k), y),
  triangle: (x, y, k) => 0.36 * k - Math.max(y, Math.abs(x) * 0.87 - y * 0.5),
};

/** How each square's mark is turned. Strokes follow the picture; folk marks alternate; planes fall as they like. */
export function turnsOf(mark: Mark, flow: Float32Array, size: number): Float32Array {
  return flow.map((a, m) => {
    const x = m % size, y = Math.floor(m / size);
    if (mark === "leaf") return ((x + y) % 2 ? 1 : -1) * (Math.PI / 4);
    if (mark === "triangle") return (x + y) % 2 ? Math.PI : 0;
    if (mark === "facet") return (((x * 73 + y * 151) % 17) / 17 - 0.5) * 0.9;
    return a;
  });
}

/**
 * The code's pull on one point of the picture: -1 = fully dark, 1 = fully light, 0 = leave the picture alone.
 * `soft` is the width of an edge in squares.
 */
function puller(mark: Mark, grid: Uint8Array, layout: Layout, s: Float32Array, turn: Float32Array) {
  const { size } = layout;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : s[y * size + x]);
  const sign = (x: number, y: number) => (x < 0 || y < 0 || x >= size || y >= size ? 1 : grid[y * size + x] ? -1 : 1);
  if (mark === "flow") return (mx: number, my: number, fx: number, fy: number) => {
    const x = fx < 0 ? mx - 1 : mx, y = fy < 0 ? my - 1 : my, u = fx < 0 ? fx + 1 : fx, v = fy < 0 ? fy + 1 : fy;
    // How much of this point belongs to dark squares and how much to light ones, and how loud each side is.
    let dark = 0, light = 0, darkS = 0, lightS = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const k = (i ? u : 1 - u) * (j ? v : 1 - v), voice = at(x + i, y + j);
      if (sign(x + i, y + j) < 0) { dark += k; darkS += k * voice; } else { light += k; lightS += k * voice; }
    }
    // Where dark meets light the pull passes through nothing, so corners round off and runs join up. Loud marks fill out.
    const way = light - dark, loud = way < 0 ? darkS / dark : lightS / light;
    const melt = Math.sign(way) * Math.min(1, Math.abs(way) * lerp(5, 10, loud)) * loud;
    // Readers look at the middle of a square, so its middle is firm. Without this core OpenCV reads far fewer frames.
    const own = s[my * size + mx], core = own > 0 ? clamp((lerp(0.3, 0.5, own) - Math.hypot(fx, fy)) / 0.16 + 0.5) * Math.min(1, 0.5 + own * 1.1) : 0;
    return core > Math.abs(melt) ? sign(mx, my) * core : melt;
  };
  const inside = INSIDE[mark], cos = turn.map(Math.cos), sin = turn.map(Math.sin);
  return (mx: number, my: number, fx: number, fy: number, soft: number) => {
    const own = s[my * size + mx], way = sign(mx, my);
    let pull = own > 0.5 ? way * (own - 0.5) * 1.1 : 0, most = Math.abs(pull);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      if (Math.abs(fx - i) > 0.9 || Math.abs(fy - j) > 0.9) continue; // no mark reaches this far
      const k = at(mx + i, my + j);
      if (k <= 0) continue;
      const m = (my + j) * size + mx + i, x = fx - i, y = fy - j, c = cos[m], n = sin[m];
      let a = clamp(inside(x * c + y * n, y * c - x * n, lerp(0.62, 1.12, k)) / soft + 0.5) * Math.min(1, 0.25 + k * 1.1);
      // A neighbour's mark may lap over the edge, but it must not talk over this square.
      if (i || j) a *= sign(mx + i, my + j) === way ? 1 : clamp(1.6 - 3.2 * (0.5 - Math.max(Math.abs(fx), Math.abs(fy))) - 0.6) * 0.5;
      if (a > most) { most = a; pull = a * sign(mx + i, my + j); }
    }
    return pull;
  };
}

/** The colours each square's mark may take, one dark and one light, or null to darken and lighten the picture itself. */
export interface Paints { dark: Float32Array; light: Float32Array }

/** Brightness `l` after a pull. A mark never lightens what is already darker than it, nor the other
 * way round, and a quiet mark stops well short of black or white, so the picture keeps its colour. */
function pulled(l: number, by: number, m: number, paints: Paints | null, own: number): number {
  const to = by < 0 ? Math.min(l, paints ? lumaAt(paints.dark, m) : lerp(62, 12, own)) : Math.max(l, paints ? lumaAt(paints.light, m) : lerp(198, 249, own));
  return l + (to - l) * Math.abs(by);
}
const lumaAt = (c: Float32Array, m: number) => luma(c[m * 3], c[m * 3 + 1], c[m * 3 + 2]);

/** Squares drawn plain: the three corners, the last alignment mark, and the notes that say how to read the rest. */
function solid(layout: Layout, m: number): boolean {
  const { kind, size } = layout, k = kind[m], x = m % size, y = Math.floor(m / size);
  return k === Kind.Finder || k === Kind.Separator || k === Kind.Info || (k === Kind.Alignment && x > size - 10 && y > size - 10);
}

export const FINE = 4; // pixels per square while working out the marks

/**
 * Works out how strong each mark has to be. Draws the code small, blurs it as a camera would, looks at the middle of
 * every square, and turns up only the squares that would be misread. A few rounds settle it.
 */
export function strengths(tone: Float32Array, grid: Uint8Array, layout: Layout, margin: number, mark: Mark, turn: Float32Array, paints: Paints | null): Float32Array {
  const { size } = layout, side = (size + BORDER * 2) * FINE;
  const base = new Float32Array(side * side).fill(255), s = new Float32Array(size * size);
  for (let y = 0; y < size * FINE; y++) for (let x = 0; x < size * FINE; x++) {
    base[(y + BORDER * FINE) * side + x + BORDER * FINE] = tone[y * size * FINE + x];
  }
  const now = base.slice(), pull = puller(mark, grid, layout, s, turn);
  for (let round = 0; round < 7; round++) {
    for (let m = 0; m < size * size; m++) {
      const mx = m % size, my = Math.floor(m / size), dark = grid[m] === 1, whole = solid(layout, m);
      for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
        const p = ((my + BORDER) * FINE + j) * side + (mx + BORDER) * FINE + i;
        now[p] = whole ? (dark ? 20 : 255) : pulled(base[p], pull(mx, my, (i + 0.5) / FINE - 0.5, (j + 0.5) / FINE - 0.5, 0.25), m, paints, s[m]);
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

/** The picture itself, with solid corners and a mark wherever `strength` asks for one. */
export function drawPhoto(photo: Float32Array, grid: Uint8Array, layout: Layout, px: number, ink: Rgb, strength: Float32Array, mark: Mark, turn: Float32Array, paints: Paints | null): Float32Array {
  const { size } = layout, side = (size + BORDER * 2) * px, inner = size * px;
  const out = new Float32Array(side * side * 3).fill(255), from = new Float32Array(3), to = new Float32Array(3), pull = puller(mark, grid, layout, strength, turn);
  for (let y = 0; y < inner; y++) for (let x = 0; x < inner; x++) {
    const mx = Math.floor(x / px), my = Math.floor(y / px), m = my * size + mx, i = (y * inner + x) * 3;
    const o = ((y + BORDER * px) * side + x + BORDER * px) * 3, dark = grid[m] === 1;
    if (solid(layout, m)) {
      if (dark) out.set(ink, o);
      continue;
    }
    from[0] = photo[i]; from[1] = photo[i + 1]; from[2] = photo[i + 2];
    const by = pull(mx, my, (x + 0.5) / px - mx - 0.5, (y + 0.5) / px - my - 0.5, 1.2 / px);
    const l = luma(from[0], from[1], from[2]), l2 = pulled(l, by, m, paints, strength[m]);
    if (!paints) toned(from, to, 0, l, l2);
    else {
      const c = by < 0 ? paints.dark : paints.light, k = l2 === l ? 0 : Math.abs(by);
      for (let j = 0; j < 3; j++) to[j] = from[j] + (c[m * 3 + j] - from[j]) * k;
    }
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
