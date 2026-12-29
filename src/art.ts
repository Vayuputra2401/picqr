/**
 * Paints a picture by hand, in code: brush strokes, points, planes, folk patterns. No model, no network, no canvas, and
 * the same picture always comes out the same. Each art also names the mark its code is drawn with, so the squares of
 * the code look like more of the same painting.
 */
import { luma } from "./picture.ts";
import type { Mark, Paints } from "./render.ts";

export type Art = "van-gogh" | "pointillist" | "cubist" | "madhubani" | "gond" | "warli";

/** What a painter is given. `flow` is the direction the picture runs in at each square, in radians. */
interface Scene { rgb: Float32Array; side: number; px: number; flow: Float32Array; size: number }
type Colour = [number, number, number];

interface Style {
  mark: Mark;
  paint: (s: Scene) => Float32Array;
  /** Pigments for the code's marks. Dark ones stay under a brightness of 55 and light ones over 195, or they misread. */
  dark: string;
  light: string;
}

export const ARTS: Record<Art, Style> = {
  "van-gogh": { mark: "stroke", paint: vanGogh, dark: "0f1f52 1a2a4a 123a3a 3a1c14 2a1238", light: "fff3c4 fde58a dff0fb f3f6d8 ffe9d2" },
  pointillist: { mark: "dot", paint: pointillist, dark: "1c1f66 4a1040 0f3f38 541a10 2a2350", light: "fff6cf ffe1d6 dcf3ff e4f7d6 f6e2ff" },
  cubist: { mark: "facet", paint: cubist, dark: "1a2550 5e121c 1b1716 1c4634 3f2560", light: "fff6da ffe48c ffd9bd d5ebf2 fbf5ea" },
  madhubani: { mark: "leaf", paint: madhubani, dark: "5c0f14 14286b 0f4424 1f1512 5a1040", light: "fdf3d9 ffe07a ffd9c2 d9eef5 e6f0c0" },
  gond: { mark: "dash", paint: gond, dark: "0f2f55 5a1512 12402a 1a1a22 431a48", light: "fdf6e3 ffdf80 ffd6b0 cfeaf0 dff0b8" },
  warli: { mark: "triangle", paint: warli, dark: "4a150c 3a0f0a 541a0e", light: "fbf4e6 f5ead6" },
};

/** A dark and a light pigment for every square: the ones nearest in hue to the picture there, with some wandering. */
export function paintsOf(art: Art, squares: Float32Array, size: number): Paints {
  const roll = dice(97), hue = (c: ArrayLike<number>, o = 0) => { const l = luma(c[o], c[o + 1], c[o + 2]) + 30; return [c[o] / l, c[o + 1] / l, c[o + 2] / l]; };
  const choose = (list: Colour[]) => {
    const hues = list.map((c) => hue(c)), out = new Float32Array(size * size * 3);
    for (let m = 0; m < size * size; m++) {
      const h = hue(squares, m * 3), far = hues.map((q) => Math.hypot(q[0] - h[0], (q[1] - h[1]) * 2, q[2] - h[2]) * 0.5 + roll() * 0.45);
      out.set(list[far.indexOf(Math.min(...far))], m * 3);
    }
    return out;
  };
  return { dark: choose(hex(ARTS[art].dark)), light: choose(hex(ARTS[art].light)) };
}

// ---- tools ----

/** The same "random" numbers every time. */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Blurs colours with two box passes each way. */
function smooth(rgb: Float32Array, side: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius)), k = 1 / (2 * r + 1);
  let a: Float32Array = rgb, b: Float32Array = new Float32Array(rgb.length);
  for (let n = 0; n < 4; n++) {
    for (let l = 0; l < side; l++) for (let c = 0; c < 3; c++) {
      const at = (i: number) => a[(l * side + Math.max(0, Math.min(side - 1, i))) * 3 + c];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < side; i++) {
        b[(i * side + l) * 3 + c] = sum * k;
        sum += at(i + r + 1) - at(i - r);
      }
    }
    const t = a === rgb ? new Float32Array(rgb.length) : a;
    a = b;
    b = t;
  }
  return a;
}

/** Which way the picture runs at each square: along its edges, and in slow swirls where it has none. */
export function flowOf(tone: Float32Array, side: number, size: number): Float32Array {
  const step = side / size, xx = new Float32Array(size * size), xy = xx.slice(), at = (x: number, y: number) => tone[Math.max(0, Math.min(side - 1, y)) * side + Math.max(0, Math.min(side - 1, x))];
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const gx = at(x + 1, y) - at(x - 1, y), gy = at(x, y + 1) - at(x, y - 1), m = Math.floor(y / step) * size + Math.floor(x / step);
    xx[m] += gx * gx - gy * gy;
    xy[m] += 2 * gx * gy;
  }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0, b = 0;
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (x + i >= 0 && x + i < size && y + j >= 0 && y + j < size) {
      const k = Math.exp(-(i * i + j * j) / 6), p = (y + j) * size + x + i;
      a += xx[p] * k;
      b += xy[p] * k;
    }
    // The gradient crosses an edge, so the edge runs a quarter turn from it (half a turn in doubled angles).
    const u = x / size, v = y / size, swirl = 2 * (Math.sin(u * 5.1 + v * 3.2) + Math.cos(v * 6.3 - u * 2.4)), calm = 2500 * step;
    out[y * size + x] = Math.atan2(-b + Math.sin(swirl) * calm, -a + Math.cos(swirl) * calm) / 2;
  }
  return out;
}

function vivid(c: Colour, by: number): Colour {
  const l = luma(...c);
  return c.map((v) => Math.max(0, Math.min(255, l + (v - l) * by))) as Colour;
}

const pick = (rgb: Float32Array, side: number, x: number, y: number): Colour => {
  const p = (Math.max(0, Math.min(side - 1, Math.round(y))) * side + Math.max(0, Math.min(side - 1, Math.round(x)))) * 3;
  return [rgb[p], rgb[p + 1], rgb[p + 2]];
};

/** One loaded brush pulled along `path`. `bristle` = how streaky the paint is, 0..60. */
function brush(out: Float32Array, side: number, path: number[], width: number, c: Colour, bristle: number, seed: number) {
  const r = width / 2, streak = Float32Array.from({ length: 9 }, dice(seed)), n = path.length / 2;
  let x0 = Infinity, y0 = Infinity, x1 = 0, y1 = 0;
  for (let i = 0; i < n; i++) { x0 = Math.min(x0, path[i * 2]); x1 = Math.max(x1, path[i * 2]); y0 = Math.min(y0, path[i * 2 + 1]); y1 = Math.max(y1, path[i * 2 + 1]); }
  for (let y = Math.max(0, Math.floor(y0 - r)); y <= Math.min(side - 1, y1 + r); y++) for (let x = Math.max(0, Math.floor(x0 - r)); x <= Math.min(side - 1, x1 + r); x++) {
    let best = Infinity, across = 0;
    for (let i = 0; i < Math.max(1, n - 1); i++) {
      const ax = path[i * 2], ay = path[i * 2 + 1], dx = (path[i * 2 + 2] ?? ax) - ax, dy = (path[i * 2 + 3] ?? ay) - ay, len = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)), d = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d < best) { best = d; across = ((x - ax) * dy - (y - ay) * dx) / Math.sqrt(len); }
    }
    best = Math.sqrt(best);
    const a = Math.max(0, Math.min(1, r - best + 0.5));
    if (!a) continue;
    const s = (Math.max(-1, Math.min(1, across / r)) + 1) * 4, i = Math.min(7, Math.floor(s)), k = (streak[i] + (streak[i + 1] - streak[i]) * (s - i) - 0.5) * bristle, p = (y * side + x) * 3;
    for (let j = 0; j < 3; j++) out[p + j] += (Math.max(0, Math.min(255, c[j] + k)) - out[p + j]) * a;
  }
}

/** Points spread evenly but not in rows, in a shuffled order. */
function scatter(side: number, gap: number, seed: number): [number, number][] {
  const roll = dice(seed), out: [number, number][] = [];
  for (let y = 0, row = 0; y < side + gap; y += gap * 0.87, row++) for (let x = (row % 2) * gap * 0.5; x < side + gap; x += gap) out.push([x + (roll() - 0.5) * gap * 0.6, y + (roll() - 0.5) * gap * 0.6]);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Follows the picture's flow from a point, both ways. */
function trail(s: Scene, x: number, y: number, length: number, steps: number): number[] {
  const walk = (way: number) => {
    const out: number[] = [];
    let px = x, py = y, last = NaN;
    for (let i = 0; i < steps; i++) {
      const m = Math.max(0, Math.min(s.size - 1, Math.floor(py / s.px))) * s.size + Math.max(0, Math.min(s.size - 1, Math.floor(px / s.px)));
      let a = s.flow[m];
      if (Number.isNaN(last) ? way < 0 : Math.cos(a - last) < 0) a += Math.PI;
      last = a;
      px += (Math.cos(a) * length) / steps / 2;
      py += (Math.sin(a) * length) / steps / 2;
      out.push(px, py);
    }
    return out;
  };
  const back = walk(-1), path: number[] = [];
  for (let i = back.length - 2; i >= 0; i -= 2) path.push(back[i], back[i + 1]);
  return [...path, x, y, ...walk(1)];
}

/** Flat colours from a small palette, and how far each pixel is from the nearest change of colour. */
function flat(rgb: Float32Array, side: number, palette: Colour[], keep: number) {
  const label = new Uint8Array(side * side), out = new Float32Array(rgb.length), far = new Float32Array(side * side).fill(1e4);
  for (let p = 0; p < side * side; p++) {
    const c = vivid([rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]], 1.5), l = luma(...c);
    let best = Infinity;
    palette.forEach((q, i) => {
      // Brightness matters most: it carries both the picture and the code.
      const d = 5 * (luma(...q) - l) ** 2 + (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2;
      if (d < best) { best = d; label[p] = i; }
    });
    for (let j = 0; j < 3; j++) out[p * 3 + j] = palette[label[p]][j] * (1 - keep) + c[j] * keep;
  }
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const p = y * side + x;
    if ((x + 1 < side && label[p] !== label[p + 1]) || (y + 1 < side && label[p] !== label[p + side])) far[p] = 0;
  }
  const near = (p: number, q: number, d: number) => { if (far[q] + d < far[p]) far[p] = far[q] + d; };
  for (let y = 1; y < side; y++) for (let x = 1; x < side - 1; x++) { const p = y * side + x; near(p, p - 1, 1); near(p, p - side, 1); near(p, p - side - 1, 1.41); near(p, p - side + 1, 1.41); }
  for (let y = side - 2; y >= 0; y--) for (let x = side - 2; x > 0; x--) { const p = y * side + x; near(p, p + 1, 1); near(p, p + side, 1); near(p, p + side + 1, 1.41); near(p, p + side - 1, 1.41); }
  return { out, far };
}

/** Lines a pen would draw `from` to `to` pixels away from every change of colour. */
function outline(out: Float32Array, far: Float32Array, from: number, to: number, c: Colour) {
  for (let p = 0; p < far.length; p++) {
    const a = Math.max(0, Math.min(1, to - far[p] + 0.5)) * Math.max(0, Math.min(1, far[p] - from + 0.5));
    if (a) for (let j = 0; j < 3; j++) out[p * 3 + j] += (c[j] - out[p * 3 + j]) * a;
  }
}

// ---- painters ----

/** Thick, curved, streaky strokes that follow the picture, broad ones first and fine ones where they are missed. */
function vanGogh(s: Scene): Float32Array {
  const { rgb, side, px } = s, out = smooth(rgb, side, px), roll = dice(7);
  for (const [width, slack] of [[1.7, 0], [0.95, 26], [0.5, 40]]) {
    const w = width * px, from = smooth(rgb, side, w * 0.3);
    for (const [x, y] of scatter(side, w * 0.8, Math.round(width * 100))) {
      const c = pick(from, side, x, y), was = pick(out, side, x, y);
      if (slack && Math.hypot(c[0] - was[0], c[1] - was[1], c[2] - was[2]) < slack) continue;
      const warm = (roll() - 0.5) * 34, lift = (roll() - 0.5) * 26, v = vivid(c, 1.45);
      brush(out, side, trail(s, x, y, w * (3.4 + roll() * 2), width > 1 ? 3 : 2), w * (0.8 + roll() * 0.4), [v[0] + warm + lift, v[1] + warm * 0.5 + lift, v[2] - warm + lift], 52, Math.floor(roll() * 1e9));
    }
  }
  return out;
}

/** Dabs of neighbouring and opposite colours on a pale ground, left for the eye to mix. */
function pointillist({ rgb, side, px }: Scene): Float32Array {
  const from = smooth(rgb, side, px * 0.22), out = Float32Array.from(smooth(rgb, side, px), (v) => v * 0.72 + 66), roll = dice(11);
  for (const [r, gap] of [[0.34, 0.52], [0.24, 0.42]]) for (const [x, y] of scatter(side, gap * px, Math.round(r * 100))) {
    const c = vivid(pick(from, side, x, y), 1.6), turn = roll(), k = 38;
    const to: Colour = turn < 0.2 ? [c[0] + k, c[1], c[2] - k] : turn < 0.4 ? [c[0] - k, c[1], c[2] + k] : turn < 0.5 ? [c[0] - k * 0.6, c[1] + k * 0.6, c[2]] : c;
    brush(out, side, [x, y], r * px * 2 * (0.8 + roll() * 0.4), to, 0, 1);
  }
  return out;
}

/** The picture broken into bold planes, each folded into a lit side and a shaded one, with heavy black lines between. */
function cubist({ rgb, side, px }: Scene): Float32Array {
  const cell = px * 3.4, n = Math.ceil(side / cell) + 2, roll = dice(23), out = new Float32Array(rgb.length), from = smooth(rgb, side, px * 0.5);
  const palette = hex("26345c 8f1f2a c8452d e2872f efc04a f6e7bd fffaf0 3d7a5a 7fae7a 3f79a8 a9cbd8 6b4a8a c98aa0 5a3a28");
  const seeds = Array.from({ length: n * n }, (_, i) => {
    const x = ((i % n) - 1 + roll()) * cell, y = (Math.floor(i / n) - 1 + roll()) * cell, a = roll() * Math.PI * 2, c = vivid(pick(from, side, x, y), 1.6), l = luma(...c);
    const far = palette.map((q) => 6 * (luma(...q) - l) ** 2 + (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2);
    const q = palette[far.indexOf(Math.min(...far))];
    return { x, y, ca: Math.cos(a), sa: Math.sin(a), c: q.map((v, j) => v * 0.7 + c[j] * 0.3) as Colour };
  });
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const gx = Math.floor(x / cell) + 1, gy = Math.floor(y / cell) + 1;
    let d1 = Infinity, d2 = Infinity, a = seeds[0], b = a;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      if (gx + i < 0 || gx + i >= n || gy + j < 0 || gy + j >= n) continue;
      const s = seeds[(gy + j) * n + gx + i], d = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d < d1) { d2 = d1; b = a; d1 = d; a = s; } else if (d < d2) { d2 = d; b = s; }
    }
    const fold = ((x - a.x) * a.ca + (y - a.y) * a.sa) / cell, light = ((fold > 0.08 ? 20 : -20) + fold * 30) * (luma(...a.c) > 200 ? 0.35 : 1), p = (y * side + x) * 3;
    const edge = (d2 - d1) / (2 * Math.hypot(a.x - b.x, a.y - b.y) || 1), line = Math.max(0, Math.min(1, px * (luma(...a.c) > 200 ? 0.05 : 0.12) - edge + 0.5)); // thin on pale planes, or it reads as code
    for (let c = 0; c < 3; c++) out[p + c] = Math.max(0, Math.min(255, a.c[c] * 0.72 + from[p + c] * 0.28 + light)) * (1 - line) + 22 * line;
  }
  return out;
}

const hex = (s: string): Colour[] => s.split(" ").map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Colour);

/** Bright flat colours, a double black line round everything, and fine hatching inside. */
function madhubani(s: Scene): Float32Array {
  const { rgb, side, px } = s, ink: Colour = [28, 18, 14], roll = dice(31);
  const { out, far } = flat(smooth(rgb, side, px * 0.45), side, hex("3a1420 8e1c1c c8321f e0701f efb22e f7dd7a fdf7e6 2f6b34 6aa24a 1f3f86 3f78b8 8fc0dc c4447a"), 0.12);
  for (const [x, y] of scatter(side, px * 0.62, 5)) {
    if (far[Math.min(side - 1, Math.max(0, Math.round(y))) * side + Math.min(side - 1, Math.max(0, Math.round(x)))] < px * 0.62) continue;
    const c = pick(out, side, x, y), l = luma(...c);
    brush(out, side, trail(s, x, y, px * (1 + roll() * 0.5), 2), px * 0.09, l > 105 ? (c.map((v) => v * (l > 200 ? 0.8 : 0.55)) as Colour) : (c.map((v) => v + (255 - v) * 0.45) as Colour), 0, 1);
  }
  outline(out, far, 0, px * 0.13, ink);
  outline(out, far, px * 0.34, px * 0.44, ink);
  return out;
}

/** Flat earth and leaf colours filled with rows of dashes and dots, the way Gond painters fill a body. */
function gond(s: Scene): Float32Array {
  const { rgb, side, px } = s, roll = dice(41);
  const { out, far } = flat(smooth(rgb, side, px * 0.5), side, hex("17263f 1d4a78 2470a0 58aebf 1f5a3c 5f9a3d 7a1f1a c23b22 e27a22 f2b632 f6e3b0 fdf8ec 5a2a5c"), 0.25);
  for (const [x, y] of scatter(side, px * 0.5, 9)) {
    if (far[Math.min(side - 1, Math.max(0, Math.round(y))) * side + Math.min(side - 1, Math.max(0, Math.round(x)))] < px * 0.3) continue;
    const c = pick(out, side, x, y), l = luma(...c), lit = l < 128, k = 0.5 + roll() * 0.2;
    brush(out, side, trail(s, x, y, roll() < 0.3 ? 1 : px * 0.42, 1), px * 0.17, (lit ? c.map((v) => v + (255 - v) * k * 0.8) : c.map((v) => v * (1 - k * 0.7))) as Colour, 0, 1);
  }
  outline(out, far, 0, px * 0.12, [20, 16, 18]);
  return out;
}

/** White rice paste on a red mud wall: the lighter the picture, the more strokes. */
function warli(s: Scene): Float32Array {
  const { rgb, side, px } = s, from = smooth(rgb, side, px * 0.3), out = new Float32Array(rgb.length), roll = dice(53);
  const wall: Colour = [112, 42, 26], paste: Colour = [250, 243, 228];
  const mud = Float32Array.from({ length: 4096 }, dice(3));
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const p = y * side + x, l = luma(from[p * 3], from[p * 3 + 1], from[p * 3 + 2]) / 255, full = Math.max(0, Math.min(1, (l - 0.6) * 5)), g = (mud[((y >> 1) * 61 + (x >> 1) * 17) & 4095] - 0.5) * 12;
    for (let j = 0; j < 3; j++) out[p * 3 + j] = (wall[j] * (0.62 + l * 0.6) + g) * (1 - full) + paste[j] * full;
  }
  for (const [x, y] of scatter(side, px * 0.42, 13)) {
    const l = luma(...pick(from, side, x, y)) / 255;
    if (roll() > (l - 0.2) * 1.9) continue;
    brush(out, side, trail(s, x, y, px * (0.5 + roll() * 0.4), 1), px * 0.15, paste, 0, 1);
  }
  return out;
}
