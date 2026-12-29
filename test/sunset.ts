import type { Pixels } from "../src/index.ts";

/** A sunset: sky fading to the horizon, a sun, dark water. */
export function sunset(side = 400): Pixels {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const v = y / side, sun = Math.hypot(x / side - 0.5, v - 0.45) < 0.14;
    const [r, g, b] = sun ? [255, 240, 190] : v < 0.6 ? [120 + 200 * v, 70 + 120 * v, 130 - 60 * v] : [30, 30 + 40 * v, 60];
    data.set([r, g, b, 255], (y * side + x) * 4);
  }
  return { data, width: side, height: side };
}
