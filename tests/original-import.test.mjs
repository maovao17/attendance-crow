import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { extractGridTimetable } from "../lib/grid-timetable.ts";
import { parseTimetableText } from "../lib/timetable-import.ts";
import { importTimetable } from "../lib/read-timetable.ts";
import { canConfirmTimetable } from "../lib/review.ts";

const directory = new URL("../test-inputs/", import.meta.url);
const fixture = existsSync(directory) ? readdirSync(directory).find((name) => name.startsWith("Screenshot ") && /\.png$/i.test(name)) : null;

test("earlier local grid import keeps merged sessions and excludes its recess column", { skip: !fixture }, async () => {
  const file = fileURLToPath(new URL(fixture, directory));
  const { data, info } = await sharp(file).grayscale().raw().toBuffer({ resolveWithObject: true });
  const worker = await createWorker("eng", 1, { langPath: new URL("../public/ocr/", import.meta.url).pathname, cacheMethod: "none" });
  await worker.setParameters({ tessedit_pageseg_mode: "7" });
  let timetable;
  try {
    timetable = await extractGridTimetable({ width: info.width, height: info.height, data, channels: 1 }, async (crop) => {
      const image = await sharp(file).extract(crop).resize({ width: crop.width * 5, height: crop.height * 5 }).png().toBuffer();
      const result = await worker.recognize(image);
      return { text: result.data.text.trim(), confidence: result.data.confidence };
    });
  } finally { await worker.terminate(); }
  assert.ok(timetable);
  const upload = new File([await readFile(file)], fixture, { type: "image/png" });
  const imported = await importTimetable(upload, { photo: async () => ({ grid: timetable, text: parseTimetableText("") }) });
  assert.equal(imported.slots.length, timetable.slots.length);
  assert.equal(canConfirmTimetable(imported.subjects, imported.slots, imported.notes, false), false);
  assert.equal(canConfirmTimetable(imported.subjects, imported.slots, imported.notes, true), true);
  assert.equal(timetable.slots.reduce((total, slot) => total + (slot.spanPeriods ?? 1), 0), 36);
  assert.deepEqual([...new Set(timetable.slots.map((slot) => slot.weekday))], [1, 2, 3, 4, 5, 6]);
  assert.ok(timetable.slots.every((slot) => slot.start !== "10:30" && slot.end !== "10:45"));
  const at = (weekday, start) => {
    const slot = timetable.slots.find((item) => item.weekday === weekday && item.start === start);
    return slot && timetable.subjects.find((subject) => subject.id === slot.subjectId)?.name;
  };
  assert.equal(at(1, "08:30"), "Cyber Sec");
  assert.equal(at(2, "09:30"), "Value Ed");
  assert.equal(at(3, "11:45"), "Cyber Sec");
  assert.equal(at(4, "13:45"), "Remedial");
  assert.match(at(5, "08:30"), /MAD Lab.*Cyber Sec/);
  assert.equal(at(6, "13:45"), "Project");
  assert.equal(timetable.slots.find((slot) => slot.weekday === 1 && slot.start === "10:45")?.spanPeriods, 2);
  assert.ok(timetable.slots.some((slot) => slot.review?.includes("Batch-specific")));
  assert.ok(timetable.slots.some((slot) => slot.review?.includes("Period time inferred")));
});
