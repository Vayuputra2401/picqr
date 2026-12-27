/** Plain pixel work: no canvas, no native code, so it runs the same in a browser and on a server. */

export interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Averages every source pixel under each output pixel. `rect` is in source pixels. Transparent parts turn white. */
export function resize(src: Pixels, w: number, h: number, rect = { x: 0, y: 0, w: src.width, h: src.height }): Float32Array {
  const out = new Float32Array(w * h * 3);
  const sx = rect.w / w, sy = rect.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = rect.y + y * sy, y1 = y0 + sy;
    for (let x = 0; x < w; x++) {
      const x0 = rect.x + x * sx, x1 = x0 + sx;
      let r = 0, g = 0, b = 0, all = 0;
      if (sx < 1 || sy < 1) {
        // Enlarging: blend the four nearest pixels.
        const cx = Math.max(0, Math.min(src.width - 1, x0 + sx / 2 - 0.5)), cy = Math.max(0, Math.min(src.height - 1, y0 + sy / 2 - 0.5));
        const ix = Math.floor(cx), iy = Math.floor(cy);
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
          const k = (i ? cx - ix : 1 - cx + ix) * (j ? cy - iy : 1 - cy + iy);
          if (k) add(Math.min(src.width - 1, ix + i), Math.min(src.height - 1, iy + j), k);
        }
      } else {
        for (let j = Math.floor(y0); j < Math.min(src.height, Math.ceil(y1)); j++) {
          const ky = Math.min(j + 1, y1) - Math.max(j, y0);
          for (let i = Math.floor(x0); i < Math.min(src.width, Math.ceil(x1)); i++) add(i, j, ky * (Math.min(i + 1, x1) - Math.max(i, x0)));
        }
      }
      const o = (y * w + x) * 3;
      out[o] = r / all; out[o + 1] = g / all; out[o + 2] = b / all;

      function add(i: number, j: number, k: number) {
        const p = (j * src.width + i) * 4, a = src.data[p + 3] / 255;
        r += k * (src.data[p] * a + 255 * (1 - a));
        g += k * (src.data[p + 1] * a + 255 * (1 - a));
        b += k * (src.data[p + 2] * a + 255 * (1 - a));
        all += k;
      }
    }
  }
  return out;
}

/** The largest square around the focus point (0..1 each way; the middle by default). */
export function squareCrop(src: Pixels, focus = { x: 0.5, y: 0.5 }, zoom = 1) {
  const side = Math.min(src.width, src.height) / Math.max(1, zoom);
  return {
    x: Math.max(0, Math.min(src.width - side, focus.x * src.width - side / 2)),
    y: Math.max(0, Math.min(src.height - side, focus.y * src.height - side / 2)),
    w: side, h: side,
  };
}

/** The whole picture in the middle of a white square. */
export function onSquare(src: Pixels): Pixels {
  const side = Math.max(src.width, src.height), data = new Uint8ClampedArray(side * side * 4).fill(255);
  const x = (side - src.width) >> 1, y = (side - src.height) >> 1;
  for (let r = 0; r < src.height; r++) data.set(src.data.subarray(r * src.width * 4, (r + 1) * src.width * 4), ((r + y) * side + x) * 4);
  return { data, width: side, height: side };
}

/** Stretches the tones so the picture has real darks and lights to hide the code in. Changes brightness, not hue. */
export function stretch(rgb: Float32Array): Float32Array {
  const hist = new Uint32Array(256);
  const n = rgb.length / 3;
  for (let i = 0; i < n; i++) hist[Math.min(255, Math.round(luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2])))]++;
  const at = (share: number) => { let sum = 0, v = 0; while (v < 255 && (sum += hist[v]) < n * share) v++; return v; };
  const lo = at(0.02), hi = Math.max(at(0.98), lo + 40), mid = Math.max(0.05, Math.min(0.95, (at(0.5) - lo) / (hi - lo)));
  // Pull the middle tone towards the middle, half way: enough to balance dark photos, not enough to wash them out.
  const gamma = Math.max(0.6, Math.min(1.6, 1 + (Math.log(0.5) / Math.log(mid) - 1) * 0.6));
  const out = new Float32Array(rgb.length);
  for (let i = 0; i < n; i++) {
    const l = luma(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]);
    const to = 255 * Math.pow(Math.max(0, Math.min(1, (l - lo) / (hi - lo))), gamma);
    toned(rgb, out, i * 3, l, to);
  }
  return out;
}

/** Moves one pixel to brightness `to`, keeping its colour as far as there is room for it. */
export function toned(src: Float32Array, out: Float32Array, o: number, from: number, to: number) {
  let r = src[o], g = src[o + 1], b = src[o + 2];
  if (to <= from) {
    const k = from > 0 ? to / from : 0;
    r *= k; g *= k; b *= k;
  } else {
    const k = Math.min(to / Math.max(from, 1), 255 / Math.max(r, g, b, 1), 1.9); // past this, colours turn neon
    r *= k; g *= k; b *= k;
    const l = luma(r, g, b), t = l < 255 ? Math.max(0, (to - l) / (255 - l)) : 0;
    r += (255 - r) * t; g += (255 - g) * t; b += (255 - b) * t;
  }
  out[o] = r; out[o + 1] = g; out[o + 2] = b;
}

export function rgba(rgb: Float32Array, width: number, height: number): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[i * 3]; data[i * 4 + 1] = rgb[i * 3 + 1]; data[i * 4 + 2] = rgb[i * 3 + 2]; data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}
