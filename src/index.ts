import { ARTS, flowOf, paintsOf, type Art } from "./art.ts";
import { drawClear } from "./clear.ts";
import { fitter } from "./fit.ts";
import { luma, onSquare, resize, rgba, squareCrop, stretch, type Pixels } from "./picture.ts";
import { codewords, fits, gridOf, Kind, layoutOf, messageBits, messageBytes, type Ecc, type Layout } from "./qr.ts";
import { BORDER, covered, drawLogo, drawPhoto, FINE, MARGINS, strengths, turnsOf, type Mark, type Paints, type Rgb } from "./render.ts";
import { stress, TRIALS, useReader, zxingReader, type Reader, type ScanReport } from "./scan.ts";

export type { Art, Ecc, Pixels, Reader, Rgb, ScanReport };
export { stress, TRIALS, useReader, zxingReader };

/** The names `art` takes. */
export const arts = Object.keys(ARTS) as Art[];

/** The smallest version each `detail` starts from. */
const DETAIL = { bold: 13, fine: 17, finest: 22 } as const;

export interface Options {
  /**
   * "clear": the picture is left as it is, with small dots on it. "photo": the picture is redrawn as the code.
   * "logo": a sharp code with the picture in the middle. Default "clear".
   */
  style?: "clear" | "photo" | "logo";
  /** Paint the picture first. In the photo style the code is drawn with the same brush. Not for logos. */
  art?: Art;
  /** "soft" runs the squares together and shows most of the picture. "dots" keeps every square apart. An art brings its own. Photo style only. */
  marks?: "soft" | "dots";
  /** The size to begin from; a hard picture may need a little finer. "bold" prints smallest, "finest" shows most of the picture. Default "fine". Photo style only. */
  detail?: keyof typeof DETAIL;
  /** Colour of the solid squares, "#rrggbb". Must be dark. Default: a near-black taken from the picture. */
  ink?: string;
  /** Spare data for stains and scratches. Default "M", "H" for logos. */
  ecc?: Ecc;
  /** 1 to 40. Bigger = finer picture, smaller squares. Default: chosen from the length of the link. */
  version?: number;
  /** What the crop keeps in the middle, 0..1 each way. */
  focus?: { x: number; y: number };
  /** 1 = as much of the picture as a square allows. */
  zoom?: number;
  /** Output pixels per QR square. Default 24 for "clear", 16 for the others. */
  scale?: number;
  /** Reads images back. Default ZXing. */
  reader?: Reader;
}

export interface Result {
  image: Pixels;
  version: number;
  ecc: Ecc;
  /** 1 = quietest marks, 5 = loudest. */
  voice: number;
  /** 0..1: how much of the picture the code itself agrees with. A plain code scores about 0.5. */
  match: number;
  /** Photo style: true when nothing gentler scanned, so the code ignores the picture and the picture only shows between its marks. */
  plain: boolean;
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
  if (options.art && !ARTS[options.art]) throw new TypeError(`There is no art called "${options.art}". Choose one of: ${arts.join(", ")}.`);
  const maker = { photo: photoMaker, clear: clearMaker, logo: logoMaker }[options.style ?? "clear"];
  if (!maker) throw new TypeError("Style is one of: clear, photo, logo.");
  return maker(picture, options);
}

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

function photoMaker(picture: Pixels, o: Options) {
  const ecc = o.ecc ?? "M", px = o.scale ?? 16, read = o.reader ?? zxingReader;
  if (o.detail && !DETAIL[o.detail]) throw new TypeError(`Detail is one of: ${Object.keys(DETAIL).join(", ")}.`);
  const crop = squareCrop(picture, o.focus, o.zoom);
  const ready = new Map<number, Prepared>();
  const prepare = (version: number) => {
    let r = ready.get(version);
    if (!r) ready.set(version, (r = prepared(picture, crop, layoutOf(version, ecc), px, o.ink, o.art, o.marks === "dots" ? "dot" : undefined)));
    return r;
  };
  // Bold asks for a small print, so there finer squares wait until everything else has been tried.
  const tries = o.detail === "bold" ? BOLD_TRIES : TRIES;
  let start = 0, last = -1;

  return async (text: string): Promise<Result> => {
    const version = o.version ?? photoVersion(bytesOf(text), ecc, DETAIL[o.detail ?? "fine"]);
    let worst: ScanReport = { passed: [], failed: [] };
    // Codes for the same picture need nearly the same marks, so begin just below what the last one needed.
    for (let t = start; t < tries.length; t++) {
      const { how, margin, finer, next } = tries[t];
      if (finer && (o.version || version + finer > 40)) continue;
      const v = version + finer, p = prepare(v), squares = p.layout.size + BORDER * 2;
      const { grid, match } = how === "busy" ? p.busy()(text, true, next) : p.calm(text, how === "calm", next);
      const strength = strengths(p.tone, grid, p.layout, MARGINS[margin], p.mark, p.turn, p.paints);
      const draw = (photo: Float32Array, scale: number) => rgba(drawPhoto(photo, grid, p.layout, scale, p.ink, strength, p.mark, p.turn, p.paints), squares * scale, squares * scale);
      // Search on a small drawing, then test the very picture that is handed back. What worked for the last link usually
      // works again, so that one goes straight to the real test.
      if (t !== last && t < tries.length - 1) {
        worst = await stress(draw(p.draft, DRAFT), squares, text, read, true);
        if (worst.failed.length) continue;
      }
      const image = draw(p.photo, px), scan = await stress(image, squares, text, read);
      if (!scan.failed.length) {
        start = Math.max(0, t - 1);
        last = t;
        return { image, version: v, ecc, voice: margin + 1, match, plain: how === "plain", scan, minPrintMm: Math.ceil(squares * 0.6) };
      }
      worst = scan;
    }
    throw new DoesNotScan(worst);
  };
}

/**
 * What to try, best looking first. "Calm" keeps lone marks out of flat areas. When it fails, turning the marks up seldom
 * helps: the trouble is a blank patch that fills with camera grain, or a place where the picture and the code look like a
 * corner mark. Another mask or finer squares cure both and look as good, so they come first. Some dark pictures only read
 * with the busier, truer greys. "Plain", an ordinary well-mixed code with the picture showing between its marks, is the
 * last resort, and the result says so.
 */
const TRIES = ([
  // how, versions finer, mask (0 = best), margins
  ["calm", 0, 0, [0]], ["calm", 0, 1, [0]], ["calm", 2, 0, [0]], ["calm", 4, 0, [0]], ["calm", 0, 2, [0]], ["calm", 0, 0, [1]], ["calm", 4, 1, [0, 1]],
  ["calm", 0, 0, [2, 3]], ["busy", 0, 0, [0, 1, 3]], ["busy", 0, 1, [1, 3]], ["calm", 0, 0, [4]], ["plain", 0, 0, [0, 1, 2, 3, 4]],
] as const).flatMap(([how, finer, next, margins]) => margins.map((margin) => ({ how, finer, next, margin })));
const rank = (t: (typeof TRIES)[number]) => (t.how === "plain" ? 2 : t.finer ? 1 : 0);
const BOLD_TRIES = [...TRIES].sort((a, b) => rank(a) - rank(b));
const DRAFT = 6;

interface Prepared {
  layout: Layout;
  photo: Float32Array;
  draft: Float32Array;
  tone: Float32Array;
  calm: ReturnType<typeof fitter>;
  busy: () => ReturnType<typeof fitter>;
  ink: Rgb;
  mark: Mark;
  turn: Float32Array;
  paints: Paints | null;
}

/** Everything about a picture that does not depend on the link. */
function prepared(picture: Pixels, crop: ReturnType<typeof squareCrop>, layout: Layout, px: number, ink?: string, art?: Art, given?: Mark): Prepared {
  const { size } = layout, side = size * px;
  // Painting costs by the pixel and strokes are broad, so paint a little smaller and enlarge.
  const canvas = art ? Math.min(px, 10) : px, wide = size * canvas;
  let photo = stretch(resize(picture, wide, wide, crop));
  const flow = flowOf(tones(photo), wide, size), mark: Mark = art ? ARTS[art].mark : (given ?? "flow");
  if (art) {
    photo = ARTS[art].paint({ rgb: photo, side: wide, px: canvas, flow, size });
    if (canvas < px) photo = resize(rgba(photo, wide, wide), side, side);
  }
  // The small copies come from the finished painting, so what is planned and tested is what is handed back.
  const whole = rgba(photo, side, side), at = (scale: number) => resize(whole, size * scale, size * scale), draft = at(DRAFT);
  let busy: ReturnType<typeof fitter> | undefined;
  return {
    layout, photo, draft, tone: tones(at(FINE)), ink: ink ? inkOf(ink) : darkestOf(draft), mark, turn: turnsOf(mark, flow, size),
    paints: art ? paintsOf(art, resize(whole, size, size), size) : null,
    calm: fitter(layout, wishOf(draft, layout, DRAFT, 0.5)),
    busy: () => (busy ??= fitter(layout, wishOf(draft, layout, DRAFT, 1))),
  };
}

/** Every loudness level of one picture, untested. For measuring, not for printing. */
export function* layers(picture: Pixels, text: string, o: { version: number; ecc: Ecc; scale?: number; art?: Art; mark?: Mark }) {
  const px = o.scale ?? 16, p = prepared(picture, squareCrop(picture), layoutOf(o.version, o.ecc), px, undefined, o.art, o.mark), squares = p.layout.size + BORDER * 2;
  const { grid, match } = p.calm(text);
  for (let v = 0; v < MARGINS.length; v++) {
    yield { voice: v + 1, match, squares, image: rgba(drawPhoto(p.photo, grid, p.layout, px, p.ink, strengths(p.tone, grid, p.layout, MARGINS[v], p.mark, p.turn, p.paints), p.mark, p.turn, p.paints), squares * px, squares * px) };
  }
}

const tones = (rgb: Float32Array) => Float32Array.from({ length: rgb.length / 3 }, (_, i) => luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]));

/** The smallest code with enough filler to bend and enough squares to draw with. */
function photoVersion(bytes: number, ecc: Ecc, from: number, free = 0.46): number {
  for (let v = from; v <= 40; v++) {
    const l = layoutOf(v, ecc), all = l.blocks.reduce((n, b) => n + b.dataLen + b.eccLen, 0) * 8;
    if ((l.dataCodewords * 8 - messageBits(bytes, v)) / all >= free) return v;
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

/**
 * What to try for a clear picture, best looking first: a smaller dot shows more picture, a bigger one stands more blur.
 * Another mask cures an unlucky patch. A code that ignores the picture is the last resort; its dots show a little more.
 */
const CLEAR_TRIES = ([
  // versions finer, mask (0 = best), dot, how much is left of a dot where the picture agrees, bent to the picture
  [0, 0, 0.46, 0.35, true], [0, 0, 0.56, 0.35, true], [0, 1, 0.56, 0.35, true], [2, 0, 0.56, 0.35, true], [0, 2, 0.56, 0.35, true], [2, 1, 0.6, 0.35, true],
  [0, 0, 0.66, 0.5, true], [0, 1, 0.66, 0.5, true], [2, 0, 0.66, 0.5, true],
  [4, 0, 0.6, 0.35, true], [4, 1, 0.6, 0.35, true], [0, 2, 0.7, 0.6, true], [2, 2, 0.7, 0.6, true], [4, 2, 0.7, 0.6, true],
  [0, 0, 0.6, 1, false], [2, 0, 0.66, 1, false], [4, 0, 0.66, 1, false], [0, 0, 0.74, 1, false], [2, 0, 0.74, 1, false],
] as const).map(([finer, next, dot, faint, bent]) => ({ finer, next, dot, faint, bent }));
/** A clear code has fewer squares and prints each one bigger than a photo code's 0.6 mm, so blur eats less of it. */
const CLEAR_MM = 0.9;

function clearMaker(picture: Pixels, o: Options) {
  const ecc = o.ecc ?? "M", px = o.scale ?? 24, read = o.reader ?? zxingReader, crop = squareCrop(picture, o.focus, o.zoom);
  // Painted once, with the same size of brush as a photo code, whatever grid the link ends up needing.
  let painted: Pixels | undefined;
  const source = () => {
    if (!o.art) return { from: picture, crop };
    if (!painted) {
      const size = 85, side = size * 12, photo = stretch(resize(picture, side, side, crop));
      painted = rgba(ARTS[o.art].paint({ rgb: photo, side, px: 12, flow: flowOf(tones(photo), side, size), size }), side, side);
    }
    return { from: painted, crop: squareCrop(painted) };
  };
  const ready = new Map<number, ReturnType<typeof prepareClear>>();
  const prepareClear = (version: number) => {
    const layout = layoutOf(version, ecc), { size } = layout, { from, crop: at } = source(), of = (scale: number) => resize(from, size * scale, size * scale, at);
    const tone = tones(of(1)), draft = of(DRAFT * 2);
    return { layout, tone, draft, photo: of(px), ink: o.ink ? inkOf(o.ink) : darkestOf(draft), fit: fitter(layout, { dark: Uint8Array.from(tone, (t) => (t < 128 ? 1 : 0)), weight: tone.map((t) => 0.1 + Math.abs(t - 128) / 128) }) };
  };
  let start = 0, last = -1;

  return async (text: string): Promise<Result> => {
    const version = o.version ?? photoVersion(bytesOf(text), ecc, 6, 0.38);
    let worst: ScanReport = { passed: [], failed: [] };
    for (let t = start; t < CLEAR_TRIES.length; t++) {
      const { finer, next, bent, ...touch } = CLEAR_TRIES[t], v = version + finer;
      if (finer && (o.version || v > 40)) continue;
      let p = ready.get(v);
      if (!p) ready.set(v, (p = prepareClear(v)));
      const { layout, tone, ink } = p, squares = layout.size + BORDER * 2, { grid, match } = p.fit(text, bent, next);
      const draw = (photo: Float32Array, scale: number) => rgba(drawClear(photo, tone, grid, layout, scale, ink, touch), squares * scale, squares * scale);
      if (t !== last && t < CLEAR_TRIES.length - 1) {
        worst = await stress(draw(p.draft, DRAFT * 2), squares, text, read, true, 0.6 / CLEAR_MM);
        if (worst.failed.length) continue;
      }
      const image = draw(p.photo, px), scan = await stress(image, squares, text, read, false, 0.6 / CLEAR_MM);
      if (!scan.failed.length) {
        start = Math.max(0, t - 1);
        last = t;
        return { image, version: v, ecc, voice: touch.dot < 0.5 ? 1 : touch.dot < 0.62 ? 2 : 3, match, plain: !bent, scan, minPrintMm: Math.ceil(squares * CLEAR_MM) };
      }
      worst = scan;
    }
    throw new DoesNotScan(worst);
  };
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
      if (!scan.failed.length) return { image, version, ecc, voice: 1, match: 1, plain: false, scan, minPrintMm: Math.ceil(squares * 0.5) };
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
