# Changelog

## 0.3.0

- **New default style, `"clear"`.** The picture is left as it is, with a small dot in the middle of each square. The code bends
  to the picture, so about 80% of the picture's darks and lights already agree with it and those dots fade out. Bigger squares,
  about twice as fast, and it works with every art style.
- The old look is `style: "photo"`. `marks` and `detail` belong to it, so add the style if you use them.
- OpenCV's reader hardly ever reads the clear style. ZXing and jsQR do. See the README.

## 0.2.0

- **Art styles.** `art: "van-gogh" | "pointillist" | "cubist" | "madhubani" | "gond" | "warli"`, also `--art` on the command line.
- **Fixed: some pictures came out as a plain, blocky code.** When one scan test failed, the engine turned its marks up louder,
  which seldom helped, and then quietly fell back to an ordinary code. It now tries another arrangement or slightly finer
  squares first. In our check of 20 pictures with four links each, 3 pictures used to fall back; none do now.
- **Finer by default.** Codes start at version 17 (85 squares across) instead of 13 (69), so they need a slightly larger
  print. `detail: "bold"` brings the old size back.
- **Softer marks by default.** They keep the picture's own colours. `marks: "dots"` brings the dots back.
- The result says when it had to use an ordinary code: `plain`.
- The second and later links for a picture are quicker.

## 0.1.1

- Codes are also tested close up.

## 0.1.0

- First version.
