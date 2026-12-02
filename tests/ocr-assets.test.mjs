import test from "node:test";
import assert from "node:assert/strict";
import { stat } from "node:fs/promises";

test("every OCR core that the browser worker can select is packaged", async () => {
  for (const name of ["worker.min.js", "eng.traineddata.gz"]) {
    assert.ok((await stat(new URL(`../public/ocr/${name}`, import.meta.url))).size > 0, `${name} is missing or empty`);
  }
  for (const suffix of ["", "-simd", "-relaxedsimd", "-lstm", "-simd-lstm", "-relaxedsimd-lstm"]) {
    for (const extension of ["wasm.js", "wasm"]) {
      const name = `tesseract-core${suffix}.${extension}`;
      const asset = new URL(`../public/ocr/${name}`, import.meta.url);
      assert.ok((await stat(asset)).size > 0, `${name} is missing or empty`);
    }
  }
});
