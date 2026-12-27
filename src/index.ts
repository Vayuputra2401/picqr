import { fitter } from "./fit.ts";
import { luma, onSquare, resize, rgba, squareCrop, stretch, type Pixels } from "./picture.ts";
import { codewords, fits, gridOf, Kind, layoutOf, messageBits, messageBytes, type Ecc, type Layout } from "./qr.ts";
import { BORDER, covered, drawLogo, drawPhoto, FINE, MARGINS, strengths, type Rgb } from "./render.ts";
import { stress, TRIALS, useReader, zxingReader, type Reader, type ScanReport } from "./scan.ts";

export type { Ecc, Pixels, Reader, Rgb, ScanReport };
export { stress, TRIALS, useReader, zxingReader };

export interface Options {
  /** "photo": the picture is the code. "logo": a sharp code with the picture in the middle. Default "photo". */
  style?: "photo" | "logo";
  /** Colour of the solid squares, "#rrggbb". Must be dark. Default: a near-black taken from the picture. */
  ink?: string;
  /** Spare data for stains and scratches. Default "M" for photos, "H" for logos. */
  ecc?: Ecc;
  /** 1 to 40. Bigger = finer picture, smaller squares. Default: chosen from the length of the link. */
  version?: number;
  /** What the crop keeps in the middle, 0..1 each way. */
  focus?: { x: number; y: number };
  /** 1 = as much of the picture as a square allows. */
  zoom?: number;
  /** Output pixels per QR square. Default 16. */
  scale?: number;
  /** Reads images back. Default ZXing. */
  reader?: Reader;
}

export interface Result {
  image: Pixels;
  version: number;
  ecc: Ecc;
  /** 1 = quietest dots, 5 = loudest. */
  voice: number;
  /** 0..1: how much of the picture the code itself agrees with. A plain code scores about 0.5. */
  match: number;
  scan: ScanReport;
  /** A sensible smallest printed width in millimetres, white border included. A rule of thumb, not a measurement. */
  minPrintMm: number;
}

/** No version of this picture and link scanned everywhere, so there is nothing safe to print. */
export class DoesNotScan extends Error {
  readonly scan: ScanReport;
  constructor(scan: ScanReport) {
    super(`This picture does not make a safe code. It failed: ${scan.failed.join(", ")}. Try another picture or the "logo" style.`);
    this.name = "DoesNotScan";
    this.scan = scan;
  }
}

/**
 * Prepares a picture once and returns a function that makes a code for any link.
 *
 *     const make = picqr(photo);
 *     const table1 = await make("https://example.com/t/1");
 *     const table2 = await make("https://example.com/t/2");
 */
export function picqr(picture: Pixels, options: Options = {}): (text: string) => Promise<Result> {
  return options.style === "logo" ? logoMaker(picture, options) : photoMaker(picture, options);
}

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

function photoMaker(picture: Pixels, o: Options) {
  const ecc = o.ecc ?? "M", px = o.scale ?? 16, read = o.reader ?? zxingReader;
  const crop = squareCrop(picture, o.focus, o.zoom);
  const ready = new Map<number, Prepared>();
  const prepare = (version: number) => {
    let r = ready.get(version);
    if (!r) ready.set(version, (r = prepared(picture, crop, layoutOf(version, ecc), px, o.ink)));
    return r;
  };

  return async (text: string): Promise<Result> => {
    const version = o.version ?? photoVersion(bytesOf(text), ecc);
    const p = prepare(version), squares = p.layout.size + BORDER * 2;
    let worst: ScanReport = { passed: [], failed: [] };
    // Codes for the same picture need nearly the same dots, so begin just below what the last one needed.
    for (let t = p.start; t < TRIES.length; t++) {
      const { how, margin } = TRIES[t];
      const { grid, match } = how === "busy" ? p.busy()(text) : p.calm(text, how === "calm");
      const strength = strengths(p.tone, grid, p.layout, MARGINS[margin]);
      const draw = (photo: Float32Array, scale: number) => rgba(drawPhoto(photo, grid, p.layout, scale, p.ink, strength), squares * scale, squares * scale);
      // Search on a small drawing, then test the very picture that is handed back.
      worst = await stress(draw(p.draft, DRAFT), squares, text, read, t < TRIES.length - 1);
      if (worst.failed.length) continue;
      const image = draw(p.photo, px), scan = await stress(image, squares, text, read);
      if (!scan.failed.length) {
        p.start = Math.max(0, t - 1);
        return { image, version, ecc, voice: margin + 1, match, scan, minPrintMm: Math.ceil(squares * 0.6) };
      }
      worst = scan;
    }
    throw new DoesNotScan(worst);
  };
}

/**
 * "Calm" keeps lone dots out of flat areas and looks best. Some dark pictures only read with the busier, truer greys.
 * And a picture of almost nothing bends the code into blank patches that camera grain fills with ghosts, so the last
 * round uses an ordinary, well-mixed code and lets the picture show between its dots.
 */
const TRIES = (["calm", "busy", "plain"] as const).flatMap((how) => MARGINS.map((_, margin) => ({ how, margin })));
const DRAFT = 6;

interface Prepared {
  layout: Layout;
  photo: Float32Array;
  draft: Float32Array;
  tone: Float32Array;
  calm: ReturnType<typeof fitter>;
  busy: () => ReturnType<typeof fitter>;
  ink: Rgb;
  start: number;
}

/** Everything about a picture that does not depend on the link. */
function prepared(picture: Pixels, crop: ReturnType<typeof squareCrop>, layout: Layout, px: number, ink?: string): Prepared {
  const at = (scale: number) => stretch(resize(picture, layout.size * scale, layout.size * scale, crop));
  const draft = at(DRAFT);
  let busy: ReturnType<typeof fitter> | undefined;
  return {
    layout, photo: at(px), draft, tone: tones(at(FINE)), ink: ink ? inkOf(ink) : darkestOf(draft), start: 0,
    calm: fitter(layout, wishOf(draft, layout, DRAFT, 0.5)),
    busy: () => (busy ??= fitter(layout, wishOf(draft, layout, DRAFT, 1))),
  };
}

/** Every loudness level of one picture, untested. For measuring, not for printing. */
export function* layers(picture: Pixels, text: string, o: { version: number; ecc: Ecc; scale?: number }) {
  const px = o.scale ?? 16, p = prepared(picture, squareCrop(picture), layoutOf(o.version, o.ecc), px), squares = p.layout.size + BORDER * 2;
  const { grid, match } = p.calm(text);
  for (let v = 0; v < MARGINS.length; v++) {
    yield { voice: v + 1, match, squares, image: rgba(drawPhoto(p.photo, grid, p.layout, px, p.ink, strengths(p.tone, grid, p.layout, MARGINS[v])), squares * px, squares * px) };
  }
}

const tones = (rgb: Float32Array) => Float32Array.from({ length: rgb.length / 3 }, (_, i) => luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]));

/** The smallest code with enough filler to bend and enough squares to draw with. */
function photoVersion(bytes: number, ecc: Ecc): number {
  for (let v = 13; v <= 40; v++) {
    const l = layoutOf(v, ecc), all = l.blocks.reduce((n, b) => n + b.dataLen + b.eccLen, 0) * 8;
    if ((l.dataCodewords * 8 - messageBits(bytes, v)) / all >= 0.46) return v;
  }
  const v = Array.from({ length: 40 }, (_, i) => i + 1).find((n) => fits(bytes, n, ecc));
  if (!v) throw new RangeError("The text is too long for a QR code.");
  return v;
}

/** Turns the picture's tones into dark and light squares, passing each square's rounding error on to its neighbours. */
function wishOf(photo: Float32Array, layout: Layout, px: number, diffuse: number) {
  const { size, kind } = layout, side = size * px;
  const tone = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sum = 0;
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      const p = ((y * px + j) * side + x * px + i) * 3;
      sum += luma(photo[p], photo[p + 1], photo[p + 2]);
    }
    tone[y * size + x] = sum / (px * px);
  }
  const dark = new Uint8Array(size * size), weight = new Float32Array(size * size), left = tone.slice();
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = y * size + x;
    dark[p] = left[p] < 128 ? 1 : 0;
    const spare = kind[p] === Kind.Data ? (left[p] - (dark[p] ? 0 : 255)) * diffuse : 0;
    if (x + 1 < size) left[p + 1] += (spare * 7) / 16;
    if (y + 1 < size) {
      if (x) left[p + size - 1] += (spare * 3) / 16;
      left[p + size] += (spare * 5) / 16;
      if (x + 1 < size) left[p + size + 1] += spare / 16;
    }
    // A wrong dot shows most on a clearly dark or clearly light part, and a little more near the middle.
    const away = Math.hypot(x / size - 0.5, y / size - 0.5);
    weight[p] = (0.15 + Math.max(0, dark[p] ? 128 - tone[p] : tone[p] - 128) / 128) * (1.15 - 0.5 * away);
  }
  return { dark, weight };
}

function logoMaker(picture: Pixels, o: Options) {
  const ecc = o.ecc ?? "H", px = o.scale ?? 16, read = o.reader ?? zxingReader;
  // A logo is shown whole, on white, unless the caller asks for a closer crop.
  if (!o.zoom && !o.focus) picture = onSquare(picture);
  const crop = squareCrop(picture, o.focus, o.zoom);
  const ink: Rgb = o.ink ? inkOf(o.ink) : [17, 17, 17];

  return async (text: string): Promise<Result> => {
    const n = bytesOf(text);
    const version = o.version ?? Array.from({ length: 40 }, (_, i) => i + 1).find((v) => fits(n, v, ecc));
    if (!version) throw new RangeError("The text is too long for a QR code.");
    const layout = layoutOf(version, ecc), squares = layout.size + BORDER * 2;
    const words = codewords(messageBytes(text, layout, "standard"), layout);
    let worst: ScanReport = { passed: [], failed: [] };
    for (let plate = largestPlate(layout), first = true; plate >= 5; plate -= 2, first = false) {
      const side = Math.round((plate - 1) * px);
      const image = rgba(drawLogo(gridOf(words, layout, 3), layout, px, ink, { rgb: resize(picture, side, side, crop), side }, plate), squares * px, squares * px);
      const scan = await stress(image, squares, text, read);
      if (!scan.failed.length) return { image, version, ecc, voice: 1, match: 1, scan, minPrintMm: Math.ceil(squares * 0.5) };
      if (first) worst = scan;
    }
    throw new DoesNotScan(worst);
  };
}

/** The widest plate that leaves every block over a quarter of its repair budget for real damage. Counted, not guessed. */
function largestPlate(layout: Layout): number {
  const { size, block, bit, blocks, kind } = layout;
  for (let plate = Math.floor(size * 0.4) | 1; plate > 5; plate -= 2) {
    const hit = blocks.map(() => new Set<number>());
    let marks = false;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (covered(x, y, size, plate)) {
      const p = y * size + x;
      if (block[p] >= 0) hit[block[p]].add(bit[p] >> 3);
      if (kind[p] === Kind.Timing || kind[p] === Kind.Info) marks = true;
    }
    if (!marks && hit.every((h, i) => h.size <= blocks[i].eccLen * 0.36)) return plate;
  }
  return 5;
}

function inkOf(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new TypeError(`Ink must look like "#1a2b3c", not "${hex}".`);
  const v = parseInt(m[1], 16), rgb: Rgb = [v >> 16, (v >> 8) & 255, v & 255];
  if (luma(...rgb) > 90) throw new RangeError(`Ink ${hex} is too light for a phone to tell from white. Pick a darker one.`);
  return rgb;
}

/** The average of the picture's darkest tenth, darkened: solid squares that belong to the picture. */
function darkestOf(photo: Float32Array): Rgb {
  const at: number[] = [];
  for (let i = 0; i < photo.length; i += 3 * 97) at.push(i);
  at.sort((a, b) => luma(photo[a], photo[a + 1], photo[a + 2]) - luma(photo[b], photo[b + 1], photo[b + 2]));
  const few = at.slice(Math.floor(at.length * 0.05), Math.max(1, Math.floor(at.length * 0.2)));
  const sum = few.reduce((s, i) => [s[0] + photo[i], s[1] + photo[i + 1], s[2] + photo[i + 2]], [0, 0, 0]).map((v) => v / few.length) as Rgb;
  const k = Math.min(1, 32 / Math.max(1, luma(...sum)));
  return sum.map((v) => Math.round(v * k)) as Rgb;
}
