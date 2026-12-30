import { arts, DoesNotScan, picqr, useReader, type Art, type Pixels } from "../src/index.ts";
declare const WASM: string;

useReader(Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0)).buffer as ArrayBuffer);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const file = $<HTMLInputElement>("file"), link = $<HTMLInputElement>("link"), go = $<HTMLButtonElement>("go"), say = $("say"), out = $<HTMLCanvasElement>("out"), save = $<HTMLAnchorElement>("save");

const art = $<HTMLSelectElement>("art");
for (const a of arts) art.add(new Option(a.replace("-", " ").replace(/\b\w/g, (c) => c.toUpperCase()), a));

async function pixels(f: File): Promise<Pixels> {
  const bmp = await createImageBitmap(f), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k)), g = c.getContext("2d")!;
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!file.files?.[0]) return void (say.textContent = "Choose a picture first.");
  go.disabled = true;
  save.hidden = true;
  say.textContent = "Drawing and testing. This takes a few seconds.";
  await new Promise((r) => setTimeout(r, 50));
  try {
    const style = new FormData($<HTMLFormElement>("form")).get("style") as "clear" | "photo" | "logo";
    const r = await picqr(await pixels(file.files[0]), { style, art: (art.value || undefined) as Art | undefined })(link.value.trim());
    out.width = r.image.width;
    out.height = r.image.height;
    out.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(r.image.data), r.image.width, r.image.height), 0, 0);
    out.hidden = false;
    save.href = out.toDataURL("image/png");
    save.hidden = false;
    say.textContent = `Read in all ${r.scan.passed.length} tests. Print it at least ${r.minPrintMm} mm wide.`;
  } catch (err) {
    out.hidden = true;
    say.textContent = err instanceof DoesNotScan || err instanceof Error ? err.message : String(err);
  } finally {
    go.disabled = false;
  }
});
