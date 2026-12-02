import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import sharp from "sharp";
import { createWorker, PSM } from "tesseract.js";
import { extractGridTimetable } from "../lib/grid-timetable.ts";
import { getLectures } from "../lib/planner.ts";

const fixture = new URL("../test-inputs/1650.jpg", import.meta.url);
const name = (timetable, slot) => timetable.subjects.find((subject) => subject.id === slot.subjectId)?.name;

test("1650.jpg imports the weekly grid without the directory, and keeps merged sessions intact", { skip: !existsSync(fixture) }, async () => {
  const file = fixture.pathname;
  const { data, info } = await sharp(file).grayscale().raw().toBuffer({ resolveWithObject: true });
  const worker = await createWorker("eng", 1, { langPath: new URL("../public/ocr/", import.meta.url).pathname, cacheMethod: "none" });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
  let timetable;
  let uncertainTime;
  try {
    const readCell = async (crop) => {
      const image = await sharp(file).extract(crop).resize({ width: crop.width * 5 }).png().toBuffer();
      const result = await worker.recognize(image);
      return { text: result.data.text.trim(), confidence: result.data.confidence };
    };
    const raster = { width: info.width, height: info.height, data, channels: 1 };
    timetable = await extractGridTimetable(raster, readCell);
    uncertainTime = await extractGridTimetable(raster, (crop) => crop.top < 90 && crop.left > 360 && crop.left < 370 ? Promise.resolve({ text: "", confidence: 0 }) : readCell(crop));
  } finally { await worker.terminate(); }
  assert.ok(timetable);
  assert.equal(timetable.slots.length, 26);
  assert.equal(timetable.slots.reduce((sum, slot) => sum + (slot.spanPeriods ?? 1), 0), 35);
  const monday = timetable.slots.filter((slot) => slot.weekday === 1).sort((a, b) => a.start.localeCompare(b.start));
  assert.deepEqual(monday.map((slot) => name(timetable, slot)), ["EW", "DIVP", "MWOC", "RE", "MWOC LAB-A"]);
  assert.deepEqual(monday.map((slot) => [slot.start, slot.end]), [["09:15", "10:05"], ["10:05", "10:55"], ["11:05", "11:55"], ["11:55", "12:45"], ["13:25", "15:55"]]);
  assert.equal(monday.at(-1).spanPeriods, 3);
  const tuesday = timetable.slots.filter((slot) => slot.weekday === 2).sort((a, b) => a.start.localeCompare(b.start));
  assert.deepEqual(tuesday.slice(-2).map((slot) => [name(timetable, slot), slot.start, slot.end]), [["ESD", "14:15", "15:05"], ["ESD", "15:05", "15:55"]]);
  assert.ok(timetable.slots.every((slot) => slot.start !== "12:45" && !/lunch|faculty|phone|\d{8,}/i.test(name(timetable, slot) ?? "")));
  assert.equal(timetable.subjects.find((subject) => subject.name === "DIVP")?.code, "DIVP");
  const uncertainSubject = uncertainTime.slots.find((slot) => slot.weekday === 1 && name(uncertainTime, slot) === "DIVP");
  assert.ok(uncertainSubject);
  assert.match(uncertainSubject.review, /time inferred/i);
  assert.ok(uncertainSubject.timeOptions.length >= 5);
  const plan = { asOf: "2026-12-06", lastDate: "2026-12-07", rule: "overall", overallTarget: 75, overallRecord: { attended: 0, held: 0 }, subjects: timetable.subjects, slots: timetable.slots, edits: {} };
  assert.equal(getLectures({ ...plan, sessionCounting: "one" }).length, 5);
  assert.equal(getLectures({ ...plan, sessionCounting: "one" }).reduce((sum, lecture) => sum + lecture.units, 0), 5);
  assert.equal(getLectures({ ...plan, sessionCounting: "each" }).reduce((sum, lecture) => sum + lecture.units, 0), 7);
});
