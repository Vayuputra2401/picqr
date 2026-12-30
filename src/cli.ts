#!/usr/bin/env node
import { parseArgs } from "node:util";
import { arts, DoesNotScan, picqr, type Art, type Ecc, type Options } from "./index.ts";

const HELP = `picqr <photo> <link> [options]

  -o, --out <file>      where to save the picture (default: qr.png)
      --style <name>    clear (default), photo or logo
      --art <name>      paint the picture first: ${arts.join(", ")}
      --marks <name>    photo style: soft (default) or dots
      --detail <name>   photo style: bold, fine (default) or finest
      --ink <#rrggbb>   colour of the solid squares
      --ecc <L|M|Q|H>   spare data for stains and scratches
      --version-no <n>  1 to 40, bigger is finer
      --zoom <n>        crop closer
      --focus <x,y>     what to keep in the middle, 0 to 1 each way
      --scale <n>       pixels per square (default 24, 16 for photo and logo)
  -h, --help`;

const { values: v, positionals: p } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o", default: "qr.png" }, style: { type: "string", default: "clear" }, ink: { type: "string" }, art: { type: "string" }, marks: { type: "string" }, detail: { type: "string" },
    ecc: { type: "string" }, "version-no": { type: "string" }, zoom: { type: "string" }, focus: { type: "string" },
    scale: { type: "string" }, help: { type: "boolean", short: "h" },
  },
});
if (v.help || p.length !== 2) {
  console.log(HELP);
  process.exit(v.help ? 0 : 1);
}

try {
  const { default: sharp } = await import("sharp").catch(() => { throw new Error("The command line needs sharp to open pictures: npm install sharp"); });
  const { data, info } = await sharp(p[0]).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const num = (s?: string) => (s === undefined ? undefined : Number(s));
  const [x, y] = (v.focus ?? "0.5,0.5").split(",").map(Number);
  const r = await picqr({ data, width: info.width, height: info.height }, {
    style: v.style as Options["style"], art: v.art as Art | undefined, marks: v.marks as Options["marks"], detail: v.detail as Options["detail"], ink: v.ink, ecc: v.ecc as Ecc | undefined, version: num(v["version-no"]), zoom: num(v.zoom), focus: { x, y }, scale: num(v.scale),
  })(p[1]);
  await sharp(r.image.data, { raw: { width: r.image.width, height: r.image.height, channels: 4 } }).removeAlpha().png().toFile(v.out);
  console.log(`${v.out}: version ${r.version}-${r.ecc}, picture match ${Math.round(r.match * 100)}%, read in all ${r.scan.passed.length} tests. Print it at least ${r.minPrintMm} mm wide.${r.plain ? "\nOnly a plain code scanned with this picture, so the picture shows less than it could. Try another crop or picture." : ""}`);
} catch (e) {
  console.error(e instanceof DoesNotScan || e instanceof Error ? e.message : e);
  process.exit(1);
}
