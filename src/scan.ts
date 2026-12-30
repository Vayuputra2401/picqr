/** Puts a finished code through what a real table does to it, and reads it back each time. */
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import { luma, type Pixels } from "./picture.ts";

export type Reader = (image: Pixels) => string | null | Promise<string | null>;
/** Load ZXing's WebAssembly from your own address ("picqr/reader.wasm" is a copy) or bytes, not from a CDN. */
export function useReader(wasm: string | ArrayBuffer): void {
  prepareZXingModule({ overrides: typeof wasm === "string" ? { locateFile: () => wasm } : { wasmBinary: wasm } });
}

/** ZXing, the reader many Android apps are built on. */
export const zxingReader: Reader = async (im) =>
  (await readBarcodes({ data: new Uint8ClampedArray(im.data), width: im.width, height: im.height, colorSpace: "srgb" } as ImageData, { formats: ["QRCode"], tryInvert: false }))[0]?.text ?? null;

interface Trial {
  name: string;
  /** Camera pixels per QR square: fewer = further away. */
  px: number;
  blur?: number; // in squares
  turn?: number; // degrees
  tilt?: number; // 0..1, how much the far edge shrinks
  noise?: number;
  light?: (u: number, v: number, l: number) => number;
}

const blob = (u: number, v: number, x: number, y: number, r: number) => Math.exp(-(((u - x) ** 2 + (v - y) ** 2) / (r * r)));

export const TRIALS: Trial[] = [
  { name: "straight on", px: 6 },
  { name: "a little closer", px: 7.5 },
  { name: "close up", px: 10.75 },
  { name: "very close", px: 14 },
  { name: "across the table", px: 3 },
  { name: "at arm's length", px: 4.1 },
  { name: "over the plate", px: 4.95 },
  { name: "out of focus", px: 5, blur: 0.45 },
  { name: "dim room", px: 5, noise: 7, light: (_u, _v, l) => 8 + l * 0.28 },
  { name: "lamp on one side", px: 5, light: (u, _v, l) => l * (0.3 + 0.7 * u) },
  { name: "glare", px: 5, light: (u, v, l) => l + (255 - l) * 0.55 * blob(u, v, 0.65, 0.4, 0.22) },
  { name: "tilted", px: 5.5, tilt: 0.28 },
  { name: "turned", px: 5, turn: 24 },
  { name: "faded print", px: 5, light: (_u, _v, l) => 75 + l * 0.55 },
  { name: "stained", px: 5, light: (u, v, l) => (Math.hypot(u - 0.42, v - 0.6) < 0.045 || Math.hypot(u - 0.7, v - 0.52) < 0.035 ? 70 : l) },
  { name: "dim, tilted and soft", px: 5, blur: 0.3, tilt: 0.18, turn: -9, noise: 4, light: (u, _v, l) => l * (0.35 + 0.3 * u) },
];

/** The trials that turn most pictures away, so a hopeless drawing is dropped early. */
const TOUGH = ["dim room", "out of focus", "dim, tilted and soft"];
const HARDEST_FIRST = [...TRIALS].sort((a, b) => Number(TOUGH.includes(b.name)) - Number(TOUGH.includes(a.name)));

export interface ScanReport { passed: string[]; failed: string[] }

/**
 * `squares` = squares along one side of the image, white border included. `focus` = how much of a trial's blur falls on
 * one square: 1 for squares of 0.6 mm, less for bigger ones, since a lens blurs the paper and not the grid.
 */
export async function stress(image: Pixels, squares: number, text: string, read: Reader = zxingReader, stopAtFirst = false, focus = 1): Promise<ScanReport> {
  // Far away, the picture between the dots blurs into them. Up close it is all there to confuse a reader, so keep it.
  const small = shrink(image, Math.round(squares * 6)), full = shrink(image, image.width);
  const passed: string[] = [], failed: string[] = [];
  for (const t of stopAtFirst ? HARDEST_FIRST : TRIALS) {
    let got: string | null = null;
    // Grain differs from frame to frame and a phone looks at many of them, so a grainy trial gets three.
    for (let frame = 0; frame < (t.noise ? 3 : 1) && got !== text; frame++) {
      try { got = await read(photograph(t.px > 6 ? full : small, squares, t, frame, focus)); } catch { /* an unreadable code is a failed trial */ }
    }
    (got === text ? passed : failed).push(t.name);
    if (stopAtFirst && failed.length) break;
  }
  return { passed, failed };
}

interface Grey { l: Float32Array; side: number }

function shrink(im: Pixels, side: number): Grey {
  const l = new Float32Array(side * side), k = im.width / side;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    let sum = 0, n = 0;
    for (let j = Math.floor(y * k); j < Math.max(Math.floor(y * k) + 1, Math.floor((y + 1) * k)); j++)
      for (let i = Math.floor(x * k); i < Math.max(Math.floor(x * k) + 1, Math.floor((x + 1) * k)); i++) {
        const p = (j * im.width + i) * 4;
        sum += luma(im.data[p], im.data[p + 1], im.data[p + 2]);
        n++;
      }
    l[y * side + x] = sum / n;
  }
  return { l, side };
}

function soften({ l, side }: Grey, sigma: number): Grey {
  const r = Math.ceil(sigma * 2.5), k = Float32Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  const total = k.reduce((a, b) => a + b), row = new Float32Array(side + r * 2);
  // Along the rows, writing columns: twice covers both directions.
  const pass = (src: Float32Array) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < side; y++) {
      row.set(src.subarray(y * side, y * side + side), r);
      row.fill(row[r], 0, r);
      row.fill(row[r + side - 1], r + side);
      for (let x = 0; x < side; x++) {
        let s = 0;
        for (let i = 0; i < k.length; i++) s += k[i] * row[x + i];
        out[x * side + y] = s / total;
      }
    }
    return out;
  };
  return { l: pass(pass(l)), side };
}

/** One imagined camera frame. Everything outside the card is a mid-grey table top. */
function photograph(src: Grey, squares: number, t: Trial, frame: number, focus: number): Pixels {
  const perSquare = src.side / squares;
  // A camera pixel averages the light that falls on it; blurring by its size before sampling does the same.
  const g = soften(src, Math.max(0.35, Math.hypot((t.blur ?? 0) * focus * perSquare, (perSquare / t.px) * 0.4)));
  const inner = squares * t.px, side = Math.round(inner * (t.turn ? 1.4 : 1.15));
  const data = new Uint8ClampedArray(side * side * 4);
  const a = ((t.turn ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), tilt = t.tilt ?? 0;
  let seed = 1234567 + frame * 7919;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const px = (x + 0.5 - side / 2) / inner, py = (y + 0.5 - side / 2) / inner;
    let u = cos * px + sin * py, v = -sin * px + cos * py;
    const depth = 1 + tilt * v; // the bottom edge is nearer the camera
    u = u / depth + 0.5;
    v = v / depth + 0.5;
    let l = 120;
    if (u >= 0 && u < 1 && v >= 0 && v < 1) {
      const sx = Math.max(0, Math.min(g.side - 1.001, u * g.side - 0.5)), sy = Math.max(0, Math.min(g.side - 1.001, v * g.side - 0.5));
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, o = iy * g.side + ix;
      l = (g.l[o] * (1 - fx) + g.l[o + 1] * fx) * (1 - fy) + (g.l[o + g.side] * (1 - fx) + g.l[o + g.side + 1] * fx) * fy;
    }
    if (t.light) l = t.light(u, v, l);
    if (t.noise) l += (random() + random() + random() - 1.5) * 2 * t.noise;
    const p = (y * side + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = l;
    data[p + 3] = 255;
  }
  return { data, width: side, height: side };
}
