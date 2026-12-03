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

test("pale weekday rows and a repeated Day / Time header keep recovered classes editable", async () => {
  const width = 700, height = 250, data = new Uint8Array(width * height).fill(250);
  const raster = { width, height, data, channels: 1 };
  const horizontal = (y, value) => { for (let x = 50; x <= 650; x++) data[y * width + x] = value; };
  const vertical = (x, top, bottom, value) => { for (let y = top; y <= bottom; y++) data[y * width + x] = value; };
  for (let y = 40; y < 80; y++) for (let x = 50; x <= 650; x++) data[y * width + x] = 150;
  for (const y of [40, 80, 120, 160, 190, 230]) horizontal(y, 200);
  for (const y of [40, 80, 120, 160, 190, 230]) for (let x = 50; x <= 650; x += 100) vertical(x, 40, 230, 220);
  const headerTimes = ["9 to 10 am", "10 to 11 am", "11 to 12 pm", "12 to 1 pm", "1 to 2 pm"];
  const repeatedTimes = ["8 to 9 am", "9 to 10 am"];
  const readCell = async (crop) => {
    if (crop.top < 78) {
      if (crop.left < 150) return { text: "Day / Time", confidence: 95 };
      return { text: headerTimes[Math.floor((crop.left - 150) / 100)] ?? "", confidence: 95 };
    }
    if (crop.top >= 155 && crop.top < 190) {
      if (crop.left < 150) return { text: "Day / Time", confidence: 95 };
      return { text: repeatedTimes[Math.floor((crop.left - 150) / 100)] ?? "", confidence: 95 };
    }
    if (crop.left < 150) return { text: crop.top < 120 ? "Monday" : crop.top < 160 ? "Tuesday" : "Saturday", confidence: 95 };
    if (crop.top < 120) return { text: crop.left < 250 ? "Math" : "", confidence: 95 };
    if (crop.top < 160) return { text: crop.left < 350 ? "Science" : "", confidence: 95 };
    return { text: crop.left < 250 ? "Statistics" : crop.left < 350 ? "OS" : "", confidence: 95 };
  };
  const grid = await extractGridTimetable(raster, readCell);
  assert.ok(grid);
  const named = grid.slots.map((slot) => ({ ...slot, name: grid.subjects.find((subject) => subject.id === slot.subjectId)?.name }));
  assert.ok(named.some((slot) => slot.weekday === 1 && slot.start === "09:00" && slot.end === "10:00" && slot.name === "Math"));
  assert.ok(named.some((slot) => slot.weekday === 2 && slot.start === "10:00" && slot.end === "11:00" && slot.name === "Science"));
  assert.ok(named.some((slot) => slot.weekday === 6 && slot.start === "08:00" && slot.end === "09:00" && slot.name === "Statistics"));
  assert.ok(named.some((slot) => slot.weekday === 6 && slot.start === "09:00" && slot.end === "10:00" && slot.name === "OS"));
});

test("dark weekday-row tables still assign subjects to their printed days and times", async () => {
  const width = 700, height = 220, data = new Uint8Array(width * height).fill(255);
  const raster = { width, height, data, channels: 1 };
  const horizontal = (y) => { for (let x = 0; x < width; x++) data[y * width + x] = 0; };
  const vertical = (x, top, bottom) => { for (let y = top; y <= bottom; y++) data[y * width + x] = 0; };
  for (const y of [40, 80, 120, 160, 200]) horizontal(y);
  for (const x of [50, 150, 250, 350, 450, 550, 650]) vertical(x, 40, 200);
  const readCell = async (crop) => {
    if (crop.top < 78) return { text: crop.left < 150 ? "Day / Time" : crop.left < 250 ? "9 to 10 am" : "10 to 11 am", confidence: 95 };
    if (crop.left < 150) return { text: crop.top < 120 ? "Monday" : "Tuesday", confidence: 95 };
    return { text: crop.top < 120 ? "Math" : "Science", confidence: 95 };
  };
  const grid = await extractGridTimetable(raster, readCell);
  assert.ok(grid);
  const named = grid.slots.map((slot) => ({ ...slot, name: grid.subjects.find((subject) => subject.id === slot.subjectId)?.name }));
  assert.ok(named.some((slot) => slot.weekday === 1 && slot.start === "09:00" && slot.name === "Math"));
  assert.ok(named.some((slot) => slot.weekday === 2 && slot.start === "10:00" && slot.name === "Science"));
});
