/** One self-contained page: open out/demo.html, drop a photo in, get a code. Nothing leaves the computer. */
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const wasm = readFileSync("node_modules/zxing-wasm/dist/reader/zxing_reader.wasm").toString("base64");
const { outputFiles } = await build({ entryPoints: ["scripts/demo-page.ts"], bundle: true, minify: true, format: "iife", write: false, platform: "browser", define: { WASM: JSON.stringify(wasm) } });
const js = outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = readFileSync("scripts/demo.html", "utf8");
mkdirSync("out", { recursive: true });
writeFileSync("out/demo.html", html.replace("<!--SCRIPT-->", () => `<script>${js}</script>`));
console.log("out/demo.html");
