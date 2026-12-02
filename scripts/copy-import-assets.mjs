import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const ocr = resolve(root, "public/ocr");
await mkdir(ocr, { recursive: true });
await copyFile(resolve(root, "node_modules/tesseract.js/dist/worker.min.js"), resolve(ocr, "worker.min.js"));
// The browser worker selects relaxed SIMD when the device supports it.
// Ship every variant it may request from a directory corePath.
for (const variant of ["tesseract-core", "tesseract-core-simd", "tesseract-core-relaxedsimd", "tesseract-core-lstm", "tesseract-core-simd-lstm", "tesseract-core-relaxedsimd-lstm"]) {
  for (const extension of ["wasm", "wasm.js"]) {
    await copyFile(resolve(root, `node_modules/tesseract.js-core/${variant}.${extension}`), resolve(ocr, `${variant}.${extension}`));
  }
}
await copyFile(resolve(root, "node_modules/@tesseract.js-data/eng/4.0.0/eng.traineddata.gz"), resolve(ocr, "eng.traineddata.gz"));
await copyFile(resolve(root, "node_modules/pdfjs-dist/build/pdf.worker.min.mjs"), resolve(root, "public/pdf.worker.min.mjs"));
