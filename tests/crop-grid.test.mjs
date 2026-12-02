import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import sharp from "sharp";
import { createWorker, PSM } from "tesseract.js";
import { pointOnImage, selectionToPixels } from "../lib/crop-selection.ts";
import { extractGridTimetable } from "../lib/grid-timetable.ts";

const source = new URL("../test-inputs/selected-study-grid.png", import.meta.url);
const original = new URL("../test-inputs/1650.jpg", import.meta.url);

async function readGrid(path, hideHeadings = false) {
  const { data, info } = await sharp(path).grayscale().raw().toBuffer({ resolveWithObject: true });
  const worker = await createWorker("eng", 1, { langPath: new URL("../public/ocr/", import.meta.url).pathname, cacheMethod: "none" });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  try {
    return await extractGridTimetable({ width: info.width, height: info.height, data, channels: 1 }, async (crop) => {
      if (hideHeadings && (path.endsWith("1650.jpg") ? crop.left < 130 && crop.top >= 69 : crop.top < 69)) return { text: "", confidence: 0 };
      const image = await sharp(path).extract(crop).resize({ width: crop.width * 5 }).png().toBuffer();
      const result = await worker.recognize(image);
      return { text: result.data.text.trim(), confidence: result.data.confidence };
    });
  } finally { await worker.terminate(); }
}

test("a 375px displayed image maps the selected rectangle to original pixels", () => {
  const bounds = { left: 20, top: 100, width: 335, height: 446.6667 };
  const start = pointOnImage(20 + 335 * 35 / 900, 100 + 446.6667 * 298 / 1200, bounds);
  const end = pointOnImage(20 + 335 * 866 / 900, 100 + 446.6667 * 856 / 1200, bounds);
  const crop = selectionToPixels({ left: start.x, top: start.y, right: end.x, bottom: end.y }, 900, 1200);
  assert.ok(Math.abs(crop.left - 35) <= 1);
  assert.ok(Math.abs(crop.top - 298) <= 1);
  assert.ok(Math.abs(crop.width - 831) <= 2);
  assert.ok(Math.abs(crop.height - 558) <= 2);
});

test("a crop without weekday headings stays adjustable instead of guessing a week", { skip: !existsSync(source) }, async () => {
  assert.equal(await readGrid(source.pathname, true), null);
});

test("the selected weekday-column grid opens a partial editable week", { skip: !existsSync(source) }, async () => {
  const grid = await readGrid(source.pathname);
  assert.ok(grid);
  assert.ok(grid.slots.length >= 24);
  const named = grid.slots.map((slot) => ({ ...slot, name: grid.subjects.find((subject) => subject.id === slot.subjectId)?.name }));
  assert.ok(named.some((slot) => slot.weekday === 1 && slot.start === "07:00" && slot.end === "08:00" && slot.name === "Math"));
  assert.ok(named.some((slot) => slot.weekday === 3 && slot.start === "08:00" && slot.name === "Science"));
  assert.ok(named.every((slot) => !/lunch|break/i.test(slot.name ?? "")));
  assert.ok(grid.notes.some((note) => /weekday.*inferred/i.test(note)));
  assert.ok(grid.notes.some((note) => /AM\/PM/i.test(note)));
});

test("weekday-row grid still reads Monday and its merged lab", { skip: !existsSync(original) }, async () => {
  const grid = await readGrid(original.pathname);
  assert.ok(grid);
  const monday = grid.slots.filter((slot) => slot.weekday === 1);
  assert.deepEqual(monday.map((slot) => grid.subjects.find((subject) => subject.id === slot.subjectId)?.name), ["EW", "DIVP", "MWOC", "RE", "MWOC LAB-A"]);
  assert.equal(monday.at(-1).spanPeriods, 3);
});

test("weekday-row crop without readable day labels does not invent Monday to Friday", { skip: !existsSync(original) }, async () => {
  assert.equal(await readGrid(original.pathname, true), null);
});
