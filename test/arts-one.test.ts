import assert from "node:assert/strict";
import { test } from "node:test";
import { arts, picqr, zxingReader } from "../src/index.ts";
import { sunset } from "./sunset.ts";

const LINK = "https://example.com/t/";

for (const art of arts.slice(0, 3)) test(`${art} reads in every trial and comes out the same twice`, async () => {
  const make = () => picqr(sunset(), { scale: 8, art })(LINK + "5");
  const [a, b] = [await make(), await make()];
  assert.equal(a.scan.failed.length, 0);
  assert.equal(await zxingReader(a.image), LINK + "5");
  assert.ok(Buffer.from(a.image.data).equals(Buffer.from(b.image.data)));
});
