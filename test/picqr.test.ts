import assert from "node:assert/strict";
import { test } from "node:test";
import { DoesNotScan, picqr, stress, TRIALS, zxingReader, type Pixels } from "../src/index.ts";

/** A sunset: sky fading to the horizon, a sun, dark water. */
function sunset(side = 400): Pixels {
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const v = y / side, sun = Math.hypot(x / side - 0.5, v - 0.45) < 0.14;
    const [r, g, b] = sun ? [255, 240, 190] : v < 0.6 ? [120 + 200 * v, 70 + 120 * v, 130 - 60 * v] : [30, 30 + 40 * v, 60];
    data.set([r, g, b, 255], (y * side + x) * 4);
  }
  return { data, width: side, height: side };
}
const LINK = "https://example.com/t/";

test("a photo code reads in every trial, and one maker serves many links", async () => {
  const make = picqr(sunset(), { scale: 8 });
  for (const n of ["1", "2"]) {
    const r = await make(LINK + n);
    assert.equal(r.scan.passed.length, TRIALS.length);
    assert.equal(await zxingReader(r.image), LINK + n);
    assert.ok(r.match > 0.75, `match ${r.match}`);
    assert.ok(r.minPrintMm > 30);
  }
});

test("a logo code reads in every trial, at every plate the engine picks", async () => {
  const r = await picqr(sunset(), { style: "logo", ink: "#7a1f12", scale: 8 })(LINK + "3");
  assert.equal(r.scan.failed.length, 0);
});

test("refuses rather than hand back a code that failed", async () => {
  await assert.rejects(picqr(sunset(), { scale: 8, reader: () => null })(LINK), DoesNotScan);
});

test("the trials are real: a scrambled picture fails them all", async () => {
  const s = await stress(sunset(300), 53, LINK);
  assert.equal(s.passed.length, 0);
});

test("ink a phone cannot tell from white is refused", () => {
  assert.throws(() => picqr(sunset(), { style: "logo", ink: "#ffd27a" }), /too light/);
  assert.throws(() => picqr(sunset(), { style: "logo", ink: "red" }), /must look like/);
});

test("says so when the text cannot fit", async () => {
  await assert.rejects(picqr(sunset(), { scale: 4 })("x".repeat(3000)), /too long/);
});
