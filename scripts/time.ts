/** Where the time goes: node scripts/time.ts <photo> <link> */
import sharp from "sharp";
import { picqr } from "../src/index.ts";
const [f, link, out] = process.argv.slice(2);
const { data, info } = await sharp(f).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const make = picqr({ data, width: info.width, height: info.height }, { version: process.env.V ? +process.env.V : undefined });
for (const n of ["a", "b"]) {
  const t = performance.now(), r = await make(link + n);
  console.log(f.split("/").pop(), `v${r.version}`, "voice", r.voice, "match", r.match.toFixed(2), Math.round(performance.now() - t), "ms");
  if (out && n === "b") await sharp(r.image.data, { raw: { width: r.image.width, height: r.image.height, channels: 4 } }).png().toFile(out);
}
