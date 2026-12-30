# Contributing

Bug reports and pull requests are welcome. For a picture that comes out badly, open an issue with the picture (one you may
share), the link's length and the options you used.

```sh
npm install
npm run types    # type check
npm test         # every version against the qrcode package, and every style through the scan tests
npm run demo     # out/demo.html, a page to try pictures in
```

Node runs the TypeScript directly, so there is nothing to build while you work.

## Where things are

| File | |
|---|---|
| `src/qr.ts` | the QR encoder, and where every bit lands |
| `src/fit.ts` | chooses the filler so the code follows the picture |
| `src/art.ts` | the painters and their pigments |
| `src/clear.ts` | the clear style: the untouched picture and its dots |
| `src/render.ts` | the photo style's marks, and how loud each has to be |
| `src/scan.ts` | the simulated camera and the reader |
| `src/index.ts` | what to try, in which order |

## Adding an art style

1. Write a painter in `src/art.ts`: it gets the picture, its size and which way it runs at each square, and returns new pixels.
   Use `dice(seed)`, never `Math.random()`, so the same picture always comes out the same.
2. Add it to the `Art` type and to `ARTS` with a mark and its pigments. Dark pigments stay under a brightness of 55 and light
   ones over 195, or readers mix them up.
3. Run `npm test`. The new style is picked up by the tests on its own.
4. Draw it for the README: `node scripts/gallery.ts palms your-style`, then `node scripts/gallery.ts`.

Name a style after a movement or a tradition, or an artist whose work is in the public domain, and say where a living
tradition comes from.

## Loosening a scan test

Please don't, unless you have scanned printed codes with several phones that show the test is too strict.
