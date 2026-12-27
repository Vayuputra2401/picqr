# picqr

Turn a photo into a QR code that still looks like the photo, and prove that it scans before you print it.

![A Hokusai print and a palm-tree sunset, each one a working QR code](examples/hero.png)

```sh
npx picqr photo.jpg "https://example.com/table/7" -o table-7.png
```

```ts
import { picqr } from "picqr";

const make = picqr(photo);            // { data, width, height }, RGBA, from a canvas or sharp
const one = await make("https://example.com/table/1");
const two = await make("https://example.com/table/2");
one.image;                            // RGBA pixels
one.minPrintMm;                       // do not print it smaller than this
```

## What is different here

**The code bends to the picture.** Most photo QR tools lay dots over a picture that had no say in where they fall. A QR
code larger than its message is padded with filler that readers skip. picqr solves for the filler that makes the code's
own dark and light squares land where the picture is dark and light. Around 80% of the squares then agree with the
picture, weighted by how much each one shows, against 50% for an ordinary code. Your link is not touched.

**Each dot is only as loud as it has to be.** The engine blurs its own drawing the way a camera would, finds the squares
that would be misread, and turns up only those.

**It proves the result.** Every code is read back, with ZXing, after 16 simulated mishaps: seven distances, poor focus, a dim
room, a lamp on one side, glare, tilt, rotation, faded ink, stains, and a mix. The two
grainy trials get three frames each, since a phone looks at many. You get the quietest version that passes
all of them. If none does, picqr throws `DoesNotScan` and tells you what failed. It never hands back a code that failed.

**One picture, many links.** Preparing the picture is done once.

**No canvas and no native code.** The same function runs in a browser, a worker and Node.

## What it cannot promise

The trials are simulations. They are not a phone, a printer or your restaurant. Print one and scan it with a few
phones before you print a hundred. Filler that departs from the standard's suggested pattern is ignored by the readers we
know of, but the standard does suggest one. Keep the white border, and say "Scan me" near the code: people do not
always recognise a picture as something to scan.

## Options

| Option | Default | |
|---|---|---|
| `style` | `"photo"` | `"logo"` gives a sharp one-colour code with the picture in the middle |
| `ink` | from the picture | colour of the solid squares; refused if too light to read |
| `ecc` | `"M"`, logo `"H"` | spare data for damage |
| `version` | from the link's length | bigger is a finer picture with smaller squares |
| `focus`, `zoom` | the middle, 1 | how the picture is cropped |
| `scale` | 16 | output pixels per square |
| `reader` | ZXing | your own `(pixels) => text or null` |

Short links make better pictures: they leave more filler to bend.

In a browser, ZXing fetches its WebAssembly file from a CDN unless you serve your own copy:

```ts
import { useReader } from "picqr";
useReader(new URL("picqr/reader.wasm", import.meta.url).href);
```

## Standing on

- Russ Cox, [QArt Codes](https://research.swtch.com/qart): choosing a code's squares by solving for free bits.
- Chu et al., *Halftone QR Codes* (SIGGRAPH Asia 2013): the picture between the dots.
- [zxing-wasm](https://github.com/Sec-ant/zxing-wasm), which reads the codes back.

Example pictures: *South Wind, Clear Sky* by Katsushika Hokusai, public domain; palm trees at Negombo by Recal Media, CC0;
both from Wikimedia Commons.

MIT licence. "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.
