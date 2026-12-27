/** How each loudness level fares, per reader: node scripts/bench.ts <link> <photo...> ("plain" = an ordinary code). */
import sharp from "sharp";
import { rgba, type Pixels } from "../src/picture.ts";
import { codewords, gridOf, layoutOf, messageBytes, type Ecc } from "../src/qr.ts";
import { BORDER, drawLogo } from "../src/render.ts";
import { stress, type Reader } from "../src/scan.ts";
import jsqr from "jsqr";
import { layers } from "../src/index.ts";

/** A small, strict reader that gives up on codes any phone reads. A second opinion, not a judge. */
const jsQR = ((jsqr as { default?: unknown }).default ?? jsqr) as (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
const jsqrReader: Reader = (im) => jsQR(new Uint8ClampedArray(im.data), im.width, im.height)?.data ?? null;

if (import.meta.main) {
  const [link, ...photos] = process.argv.slice(2);
  const V = Number(process.env.V ?? 15), E = (process.env.E ?? "M") as Ecc;
  const row = async (name: string, im: Pixels, squares: number) => {
    const [a, b] = [await stress(im, squares, link, jsqrReader), await stress(im, squares, link)];
    console.log(name.padEnd(12), "jsQR fails:", a.failed.join(", ") || "-", "| zxing fails:", b.failed.join(", ") || "-");
  };
  for (const f of photos) {
    if (f === "plain") {
      const l = layoutOf(V, E), s = l.size + BORDER * 2;
      await row("plain " + V, rgba(drawLogo(gridOf(codewords(messageBytes(link, l, "standard"), l), l, 3), l, 16, [0, 0, 0], null, 0), s * 16, s * 16), s);
      continue;
    }
    const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const { voice, image, squares, match } of layers({ data, width: info.width, height: info.height }, link, { version: V, ecc: E })) {
      await row(`${voice} (${match.toFixed(2)})`, image, squares);
      if (process.env.OUT) await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toFile(`${process.env.OUT}-${voice}.png`);
    }
  }
}
