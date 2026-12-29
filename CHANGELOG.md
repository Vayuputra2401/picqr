# Changelog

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
