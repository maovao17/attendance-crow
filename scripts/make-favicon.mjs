import { access, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";

const root = resolve(import.meta.dirname, "..");
const input = resolve(root, "public/brand/attendance-crow.png");
const output = resolve(root, "public/brand/favicon.png");
const markOutput = resolve(root, "public/brand/crow-mark.png");
await access(input);
await mkdir(resolve(root, "public/brand"), { recursive: true });
const trimmed = await sharp(input).trim({ background: "#00000000", threshold: 10 }).png().toBuffer();
await sharp(trimmed).resize(240, 240, { fit: "contain", background: "#00000000" })
  .extend({ top: 8, bottom: 8, left: 8, right: 8, background: "#00000000" })
  .png().toFile(markOutput);
const crow = await sharp(trimmed).resize(52, 52, { fit: "contain" }).png().toBuffer();
await sharp({ create: { width: 64, height: 64, channels: 4, background: "#f8f6ef" } })
  .composite([{ input: crow, gravity: "centre" }]).png().toFile(output);
console.log(`Created ${markOutput} and ${output}`);
