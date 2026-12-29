# picqr

Turn a picture into a QR code that still looks like the picture, paint it in an art style if you like, and prove that it
scans before you print it.

![A Hokusai print and a palm-tree sunset, each one a working QR code](examples/hero.png)

One picture, seven ways. Every one of these is a working code:

![The same sunset as a photo, van Gogh, pointillist, cubist, Madhubani, Gond and Warli code](examples/arts-palms.jpg)

## Install

You need Node 22.18 or newer. In a browser project, any bundler works.

```sh
npm install github:Vayuputra2401/picqr
```

To open picture files in Node, or to use the command line, add [sharp](https://sharp.pixelplumbing.com): `npm install sharp`.
In a browser you don't need it.

## Use it from the command line

```sh
npx picqr photo.jpg "https://example.com/table/7" -o table-7.png
npx picqr photo.jpg "https://example.com/table/7" --art van-gogh -o table-7.png
npx picqr --help
```

Run these in a folder where you installed picqr and sharp.

## Use it in Node

```ts
import sharp from "sharp";
import { picqr } from "picqr";

const { data, info } = await sharp("photo.jpg").rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const make = picqr({ data, width: info.width, height: info.height }, { art: "gond" });

const one = await make("https://example.com/table/1");
const two = await make("https://example.com/table/2");   // the picture is prepared once, so this is quicker

const { image } = one;
await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } }).png().toFile("table-1.png");
```

## Use it in a browser

```ts
import { picqr, useReader } from "picqr";

useReader(new URL("picqr/reader.wasm", import.meta.url).href);   // your own copy; without this line it comes from a CDN

const bitmap = await createImageBitmap(file);                    // file: from an <input type="file">
const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), pen = canvas.getContext("2d")!;
pen.drawImage(bitmap, 0, 0);

const { image } = await picqr(pen.getImageData(0, 0, bitmap.width, bitmap.height))("https://example.com");
canvas.width = image.width;
canvas.height = image.height;
pen.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
```

A code takes several seconds of solid work, so run it in a Web Worker. To try it without writing anything, run
`npm run demo` in a copy of this repository and open `out/demo.html`: one page, and your picture stays on your computer.

## Art styles

`art` paints the picture first, then draws the code with the same brush and pigments, so its squares look like more of the
painting.

| `art` | The picture | The code |
|---|---|---|
| `van-gogh` | thick curved strokes that follow the shapes | brush strokes |
| `pointillist` | dabs of neighbouring and opposite colours | points |
| `cubist` | bold planes, each with a lit and a shaded side | tilted planes |
| `madhubani` | flat bright colours, double outlines, fine hatching | leaves |
| `gond` | earth and leaf colours filled with dashes and dots | dashes |
| `warli` | white rice paste on a mud-red wall | triangles |

![A Hokusai print in each of the styles](examples/arts-red-fuji.jpg)

It is all plain drawing code: no AI model, no network, and the same picture always comes out the same. Madhubani, Gond and
Warli are living traditions from Bihar, Madhya Pradesh and Maharashtra. These styles only borrow their look. If you want the
real thing, commission a painter and give picqr the painting.

For any other style, restyle the picture however you like, with a filter, an AI tool or a paintbrush, and pass in the result.

## Options

| Option | Default | |
|---|---|---|
| `art` | none | a style from the table above; `arts` lists them |
| `marks` | `"soft"` | `"soft"` shows most of the picture; `"dots"` keeps every square apart. An art brings its own marks |
| `detail` | `"fine"` | `"bold"` prints smallest, `"finest"` shows most of the picture. A hard picture may end up a little finer |
| `style` | `"photo"` | `"logo"` gives a sharp one-colour code with the picture in the middle |
| `ink` | from the picture | colour of the solid squares; refused if too light to read |
| `focus`, `zoom` | the middle, 1 | how the picture is cropped |
| `scale` | 16 | output pixels per square |
| `ecc` | `"M"`, logo `"H"` | spare data for damage |
| `version` | from `detail` and the link | the exact QR version, 1 to 40 |
| `reader` | ZXing | your own `(pixels) => text or null` |

## What you get back

| Field | |
|---|---|
| `image` | `{ data, width, height }`, RGBA |
| `minPrintMm` | don't print it smaller than this, white border included |
| `scan` | the names of the tests it passed |
| `plain` | true if only an ordinary code scanned, so the picture shows less than it could. Try another crop |
| `match` | how much of the picture the code agrees with; an ordinary code scores about 0.5 |
| `version`, `ecc`, `voice` | the QR version, its spare data, and how loud the marks are, 1 to 5 |

If nothing scans, picqr throws `DoesNotScan` with the tests that failed. It never hands back a code that failed.

## Getting a good one

- Use a short link. It leaves more of the code free to follow the picture.
- Clear shapes and strong light work best. Large mid-grey areas show the code most.
- Too blocky? Try `detail: "finest"` and print it larger.
- Going somewhere dim, or far from the reader? Use `marks: "dots"` with `detail: "bold"`.

## How it works

**The code bends to the picture.** A QR code larger than its message is padded with filler that readers skip. picqr solves
for the filler that makes the code's own dark and light squares land where the picture is dark and light. Close to 90% of the
squares then agree with the picture, weighted by how much each one shows, against 50% for an ordinary code. Your link is not
touched.

**Each mark is only as loud as it has to be.** The engine blurs its own drawing the way a camera would, finds the squares
that would be misread, and turns up only those.

**It proves the result.** Every code is read back with ZXing after 16 simulated mishaps: seven distances, poor focus, a dim
room, a lamp on one side, glare, tilt, rotation, faded ink, stains, and a mix. The two grainy trials get three frames each,
since a phone looks at many.

## What it cannot promise

The trials are simulations. They are not a phone, a printer or your restaurant. **Print one and scan it with a few phones
before you print a hundred.**

Readers differ. ZXing passes everything picqr returns, because that is the test. In our check of 20 picture codes
under blur, dim light and tilt, the jsQR library read 99% of the views and OpenCV's stricter reader only 63%. `marks: "dots"`
with `detail: "bold"` is only slightly firmer there (66%). These are simulated views, so test a printed copy with a few
phones before you print many. A plain black code beats any picture.

Filler that departs from the standard's suggested pattern is ignored by the readers we know of, but the standard does suggest
one. Keep the white border, and say "Scan me" near the code: people do not always recognise a picture as something to scan.

## Working on it

```sh
git clone https://github.com/Vayuputra2401/picqr && cd picqr && npm install
npm test
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add an art style, and [CHANGELOG.md](CHANGELOG.md) for what changed.

## Standing on

- Russ Cox, [QArt Codes](https://research.swtch.com/qart): choosing a code's squares by solving for free bits.
- Chu et al., *Halftone QR Codes* (SIGGRAPH Asia 2013): the picture between the dots.
- Aaron Hertzmann, *Painterly Rendering with Curved Brush Strokes of Multiple Sizes* (SIGGRAPH 1998): broad strokes first.
- [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), which reads the codes back.

Example pictures: *South Wind, Clear Sky* by Katsushika Hokusai, public domain; palm trees at Negombo by Recal Media, CC0;
both from Wikimedia Commons.

MIT licence. "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.
