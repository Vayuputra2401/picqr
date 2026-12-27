/** Redraws examples/hero.png: node scripts/hero.ts */
import sharp from "sharp";
import { picqr } from "../src/index.ts";

const SIDE = 900, GAP = 60;
const codes = await Promise.all(["red-fuji", "palms"].map(async (name) => {
  const { data, info } = await sharp(`examples/${name}.jpg`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { image } = await picqr({ width: info.width, height: info.height, data: new Uint8ClampedArray(data) })("https://github.com/Vayuputra2401/picqr");
  return sharp(Buffer.from(image.data.buffer), { raw: { width: image.width, height: image.height, channels: 4 } }).resize(SIDE).png().toBuffer();
}));
await sharp({ create: { width: SIDE * 2 + GAP, height: SIDE, channels: 3, background: "#ffffff" } })
  .composite(codes.map((input, i) => ({ input, left: i * (SIDE + GAP), top: 0 }))).png({ palette: true }).toFile("examples/hero.png");
