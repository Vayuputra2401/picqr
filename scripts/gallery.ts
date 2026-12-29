/** Redraws examples/arts: node scripts/gallery.ts <picture> <art|photo>, or with no arguments the labelled sheets. */
import { existsSync } from "node:fs";
import sharp from "sharp";
import { arts, picqr, type Art } from "../src/index.ts";

const LINK = "https://github.com/Vayuputra2401/picqr", [name, art] = process.argv.slice(2);
if (name) {
  const { data, info } = await sharp(`examples/${name}.jpg`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const r = await picqr({ width: info.width, height: info.height, data: new Uint8ClampedArray(data) }, { art: art === "photo" ? undefined : (art as Art) })(LINK);
  await sharp(Buffer.from(r.image.data.buffer), { raw: { width: r.image.width, height: r.image.height, channels: 4 } }).flatten().resize(1100).png({ palette: true, colours: 256 }).toFile(`examples/arts/${name}-${art}.png`);
  console.log(name, art, `v${r.version}`, "marks", r.voice, r.plain ? "PLAIN" : "", r.scan.passed.length, "tests");
} else for (const pic of ["palms", "red-fuji"]) {
  const W = 620, GAP = 36, CAP = 56, files = [`examples/${pic}.jpg`, ...["photo", ...arts].map((a) => `examples/arts/${pic}-${a}.png`)].filter((f) => existsSync(f));
  const titles = ["the picture", "photo (default)", ...arts], cols = 4, rows = Math.ceil(files.length / cols);
  const parts = await Promise.all(files.map(async (f, i) => {
    const left = GAP + (i % cols) * (W + GAP), top = GAP + Math.floor(i / cols) * (W + CAP + GAP);
    const label = Buffer.from(`<svg width="${W}" height="${CAP}"><text x="${W / 2}" y="38" text-anchor="middle" font-family="Georgia,serif" font-size="30" fill="#1c1814">${titles[i]}</text></svg>`);
    return [{ input: await sharp(f).resize(W, W, { fit: "cover" }).png().toBuffer(), left, top }, { input: label, left, top: top + W }];
  }));
  await sharp({ create: { width: GAP + cols * (W + GAP), height: GAP + rows * (W + CAP + GAP), channels: 3, background: "#ffffff" } }).composite(parts.flat()).jpeg({ quality: 88 }).toFile(`examples/arts-${pic}.jpg`);
}
