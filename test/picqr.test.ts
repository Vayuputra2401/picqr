import assert from "node:assert/strict";
import { test } from "node:test";
import { DoesNotScan, picqr, stress, TRIALS, zxingReader, type Pixels } from "../src/index.ts";
import { sunset } from "./sunset.ts";

const LINK = "https://example.com/t/";

test("even a picture of almost nothing reads in every trial, and one maker serves many links", async () => {
  const make = picqr(sunset(), { scale: 8 });
  for (const n of ["1", "2"]) {
    const r = await make(LINK + n);
    assert.equal(r.scan.passed.length, TRIALS.length);
    assert.equal(await zxingReader(r.image), LINK + n);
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

/** A bowl on a pure white ground: big blank patches, which a camera's grain fills with ghosts. */
function onWhite(side = 400): Pixels {
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const u = x / side - 0.5, v = y / side - 0.55, r = Math.hypot(u, v * 1.3);
    if (r < 0.36) data.set(r > 0.3 ? [40, 60, 90, 255] : [150 + 90 * Math.sin(x / 9), 90 + 70 * Math.cos(y / 11), 40, 255], (y * side + x) * 4);
  }
  return { data, width: side, height: side };
}

test("a picture on white keeps its own code instead of quietly falling back to a plain one", async () => {
  const r = await picqr(onWhite(), { scale: 8 })(LINK + "4");
  assert.equal(r.plain, false);
  assert.ok(r.match > 0.75, `match ${r.match}`);
  assert.equal(r.scan.failed.length, 0);
});

test("an art or a detail it does not know is refused by name", () => {
  assert.throws(() => picqr(sunset(), { art: "picasso" as never }), /Choose one of: van-gogh/);
  assert.throws(() => picqr(sunset(), { detail: "huge" as never }), /Detail is one of/);
});

test("bold prints smaller than fine", async () => {
  const waves = sunset();
  for (let p = 0; p < waves.data.length; p += 4) for (let c = 0; c < 3; c++) waves.data[p + c] = 128 + 110 * Math.sin((p % 1600) / 90 + c) * Math.cos(p / 1600 / 23);
  const [bold, fine] = [await picqr(waves, { scale: 8, detail: "bold" })(LINK), await picqr(waves, { scale: 8 })(LINK)];
  assert.ok(bold.minPrintMm < fine.minPrintMm, `${bold.minPrintMm} mm and ${fine.minPrintMm} mm`);
});
