import test from "node:test";
import assert from "node:assert/strict";
import { parseTimetableText } from "../lib/timetable-import.ts";
import { importTimetable } from "../lib/read-timetable.ts";

test("extracts weekday, time, and subject rows for review", () => {
  const parsed = parseTimetableText("Monday 09:00-09:50 Mathematics\n10:00-10:50 Physics\nTuesday 2:00-2:50 Computer Science");
  assert.equal(parsed.slots.length, 3);
  assert.deepEqual(parsed.slots.map((slot) => [slot.weekday, slot.start, slot.end]), [[1, "09:00", "09:50"], [1, "10:00", "10:50"], [2, "14:00", "14:50"]]);
  assert.deepEqual(parsed.subjects.map((subject) => subject.name), ["Mathematics", "Physics", "Computer Science"]);
});

test("unreadable timetable text never becomes sample periods", () => {
  const parsed = parseTimetableText("A blurry timetable image with no readable times");
  assert.equal(parsed.slots.length, 0);
  assert.equal(parsed.subjects.length, 0);
});

test("reads a simple timetable grid without assigning every column to the last weekday", () => {
  const parsed = parseTimetableText("Time | Monday | Tuesday\n09:00-09:50 | Mathematics | Physics\n10:00-10:50 | English | Chemistry");
  assert.deepEqual(parsed.slots.map((slot) => [slot.weekday, slot.start]), [[1, "09:00"], [2, "09:00"], [1, "10:00"], [2, "10:00"]]);
  assert.equal(parsed.subjects.length, 4);
});

test("an unreadable photo gives a concrete retry step instead of sample data", async () => {
  const file = new File(["not an image"], "blurred.png", { type: "image/png" });
  await assert.rejects(
    importTimetable(file, { photo: async () => ({ grid: null, text: parseTimetableText("unreadable") }) }),
    /Include both in the selected area, or enter periods manually/,
  );
});
