import assert from "node:assert/strict";
import { test } from "node:test";
import QRCode from "qrcode";
import { fitter } from "../src/fit.ts";
import { codewords, fits, gridOf, layoutOf, messageBytes, type Ecc } from "../src/qr.ts";

const LINK = "https://example.com/t/42";

test("matches the qrcode package square for square, for every version, level and a mask each", () => {
  for (let version = 1; version <= 40; version++) for (const ecc of ["L", "M", "Q", "H"] as Ecc[]) {
    const mask = (version % 8) as 0;
    const text = fits(LINK.length, version, ecc) ? LINK : "hi";
    const layout = layoutOf(version, ecc);
    const ours = gridOf(codewords(messageBytes(text, layout, "standard"), layout), layout, mask);
    const theirs = QRCode.create([{ data: new TextEncoder().encode(text), mode: "byte" }], { version, errorCorrectionLevel: ecc, maskPattern: mask });
    assert.deepEqual([...ours], [...theirs.modules.data].map(Number), `${version}-${ecc}`);
  }
});

test("refuses text that does not fit", () => {
  assert.throws(() => messageBytes("x".repeat(200), layoutOf(3, "M"), "standard"), /too long/);
});

test("the filler really bends the code: far more of the picture comes true than in a plain code", () => {
  const layout = layoutOf(12, "M");
  const n = layout.size * layout.size;
  const dark = Uint8Array.from({ length: n }, (_, p) => (Math.hypot((p % layout.size) - 32, Math.floor(p / layout.size) - 32) < 18 ? 1 : 0));
  const { match } = fitter(layout, { dark, weight: new Float32Array(n).fill(1) })(LINK);
  assert.ok(match > 0.75, `match ${match}`);
});
