import test from "node:test";
import assert from "node:assert/strict";
import { calculatePlan, compareSelection, getLectures } from "../lib/planner.ts";

function fifteenRemaining() {
  return {
    asOf: "2026-11-29",
    lastDate: "2026-12-04",
    rule: "overall",
    overallTarget: 75,
    subjects: [{ id: "a", name: "Math", code: "M", attended: 18, held: 25, target: 75, color: "#ddd" }],
    slots: Array.from({ length: 5 }, (_, index) => [
      { id: `slot-${index}-1`, weekday: index + 1, subjectId: "a", start: "09:00", end: "09:50" },
      { id: `slot-${index}-2`, weekday: index + 1, subjectId: "a", start: "10:00", end: "10:50" },
      { id: `slot-${index}-3`, weekday: index + 1, subjectId: "a", start: "11:00", end: "11:50" },
    ]).flat(),
    edits: {},
  };
}

test("18/25 with 15 remaining at 75% recovers after 3 and needs 12 to finish", () => {
  const result = calculatePlan(fifteenRemaining());
  assert.equal(result.remaining, 15);
  assert.equal(result.consecutiveNeeded, 3);
  assert.equal(result.recoveryDate, "2026-11-30");
  assert.equal(result.required, 12);
  assert.equal(result.possible, true);
});

test("a holiday removes only that date's lectures without adding absences", () => {
  const input = fifteenRemaining();
  input.edits = { "2026-11-30": { holiday: true } };
  const result = calculatePlan(input);
  assert.equal(result.remaining, 12);
  assert.equal(result.currentPercent, 72);
  assert.equal(result.missedIds.length, 0);
  assert.equal(getLectures(input).filter((lecture) => lecture.date === "2026-11-30").length, 0);
  assert.equal(getLectures(input).filter((lecture) => lecture.date === "2026-12-01").length, 3);
});

test("overall target can be met while one subject is below its target", () => {
  const input = {
    ...fifteenRemaining(),
    asOf: "2026-12-04",
    lastDate: "2026-12-04",
    subjects: [
      { id: "a", name: "Math", code: "M", attended: 10, held: 10, target: 75, color: "#ddd" },
      { id: "b", name: "Physics", code: "P", attended: 5, held: 10, target: 75, color: "#eee" },
    ],
    edits: {},
  };
  const overall = calculatePlan({ ...input, rule: "overall" });
  const both = calculatePlan({ ...input, rule: "both" });
  assert.equal(overall.currentPercent, 75);
  assert.equal(overall.activeTargetsMetNow, true);
  assert.equal(both.activeTargetsMetNow, false);
  assert.equal(both.subjectResults[1].finalPercent, 50);
  assert.equal(both.possible, false);
});

test("previewing a missed lecture changes forecast, not the recorded counts", () => {
  const input = fifteenRemaining();
  const firstId = getLectures(input)[0].id;
  const result = calculatePlan(input, { lectureIds: [firstId], dates: [] });
  assert.equal(result.currentPercent, 72);
  assert.equal(input.subjects[0].attended, 18);
  assert.equal(result.available, 14);
  assert.equal(result.missedIds.length, 1);
  assert.equal(result.consecutiveNeeded, 6);
});

test("half-day, cancellation, and extra class affect only scheduled periods", () => {
  const input = fifteenRemaining();
  input.slots.push({ id: "afternoon", weekday: 1, subjectId: "a", start: "14:00", end: "14:50" });
  input.edits = { "2026-11-30": { halfDay: true, cancelled: ["slot-0-2"], extras: [{ id: "extra", subjectId: "a", start: "11:30", end: "12:20" }] } };
  const monday = getLectures(input).filter((lecture) => lecture.date === "2026-11-30");
  assert.equal(monday.length, 3);
  assert.equal(monday.some((lecture) => lecture.id.endsWith("afternoon")), false);
  assert.equal(monday.some((lecture) => lecture.id.endsWith("extra")), true);
});

test("next lecture compares 19/26 with 18/26 at the same point, then undo restores 18/25", () => {
  const input = fifteenRemaining();
  const first = getLectures(input)[0];
  const before = calculatePlan(input);
  const comparison = compareSelection(input, { kind: "lecture", id: first.id });
  assert.ok(comparison);
  assert.deepEqual([comparison.attend.attended, comparison.attend.held], [19, 26]);
  assert.deepEqual([comparison.miss.attended, comparison.miss.held], [18, 26]);
  assert.equal(comparison.attend.percent.toFixed(1), "73.1");
  assert.equal(comparison.miss.percent.toFixed(1), "69.2");
  assert.equal(comparison.miss.consecutiveNeeded, 6);
  assert.equal(comparison.miss.required, 12);
  assert.equal(comparison.miss.available, 14);
  assert.equal(comparison.miss.recoveryDate, "2026-12-02");
  assert.equal(calculatePlan(input).required, before.required);
  assert.deepEqual([input.subjects[0].attended, input.subjects[0].held], [18, 25]);
});

test("18/24 previewing one missed period recovers after three and undo keeps 18/24", () => {
  const input = fifteenRemaining();
  input.subjects[0].held = 24;
  const first = getLectures(input)[0];
  const preview = compareSelection(input, { kind: "lecture", id: first.id });
  assert.ok(preview);
  assert.deepEqual([preview.miss.attended, preview.miss.held], [18, 25]);
  assert.equal(preview.miss.percent, 72);
  assert.equal(preview.miss.consecutiveNeeded, 3);
  assert.deepEqual([preview.miss.attended + preview.miss.consecutiveNeeded, preview.miss.held + preview.miss.consecutiveNeeded], [21, 28]);
  assert.equal(calculatePlan(input).currentPercent, 75);
  assert.deepEqual([input.subjects[0].attended, input.subjects[0].held], [18, 24]);
});

test("whole-day preview counts every period and holiday removes the selection", () => {
  const input = fifteenRemaining();
  const day = compareSelection(input, { kind: "day", date: "2026-11-30" });
  assert.ok(day);
  assert.equal(day.affected.length, 3);
  assert.deepEqual([day.attend.attended, day.attend.held], [21, 28]);
  assert.deepEqual([day.miss.attended, day.miss.held], [18, 28]);
  assert.equal(day.miss.required, 12);
  assert.equal(day.miss.available, 12);
  input.edits = { "2026-11-30": { holiday: true } };
  assert.equal(compareSelection(input, { kind: "day", date: "2026-11-30" }), null);
  assert.equal(calculatePlan(input).missedIds.length, 0);
});

test("an overall-only pair is used instead of subject records", () => {
  const input = { ...fifteenRemaining(), overallRecord: { attended: 18, held: 25 } };
  input.subjects[0].attended = 0;
  input.subjects[0].held = 0;
  const first = getLectures(input)[0];
  const comparison = compareSelection(input, { kind: "lecture", id: first.id });
  assert.equal(calculatePlan(input).currentPercent, 72);
  assert.deepEqual([comparison.attend.attended, comparison.attend.held], [19, 26]);
});

test("both identifies the subject that limits recovery despite sufficient overall attendance", () => {
  const input = {
    ...fifteenRemaining(),
    rule: "both",
    lastDate: "2026-11-30",
    subjects: [
      { id: "a", name: "Math", code: "M", attended: 10, held: 10, target: 75, color: "#ddd" },
      { id: "b", name: "Physics", code: "P", attended: 5, held: 10, target: 75, color: "#eee" },
    ],
  };
  const first = getLectures(input)[0];
  const comparison = compareSelection(input, { kind: "lecture", id: first.id });
  assert.ok(comparison);
  assert.equal(comparison.miss.possible, false);
  assert.ok(comparison.miss.limiting.includes("Physics"));
});

test("a merged lab remains one selectable session while its attendance weight follows the college rule", () => {
  const base = {
    asOf: "2026-12-06", lastDate: "2026-12-07", rule: "overall", overallTarget: 75,
    overallRecord: { attended: 18, held: 24 },
    subjects: [{ id: "a", name: "MWOC LAB-A", code: "MWOC LAB-A", attended: 0, held: 0, target: 75, color: "#ddd" }],
    slots: [
      { id: "lab", weekday: 1, subjectId: "a", start: "13:25", end: "15:55", spanPeriods: 3 },
      { id: "esd-one", weekday: 1, subjectId: "a", start: "16:00", end: "16:50" },
      { id: "esd-two", weekday: 1, subjectId: "a", start: "16:50", end: "17:40" },
    ], edits: {},
  };
  const one = { ...base, sessionCounting: "one" };
  const each = { ...base, sessionCounting: "each" };
  assert.equal(getLectures(one).length, 3);
  assert.deepEqual(getLectures(one).map((lecture) => lecture.units), [1, 1, 1]);
  assert.deepEqual(getLectures(each).map((lecture) => lecture.units), [3, 1, 1]);
  assert.notEqual(getLectures(each)[1].id, getLectures(each)[2].id);
  const labId = getLectures(each)[0].id;
  assert.equal(compareSelection(each, { kind: "lecture", id: labId }).miss.held, 27);
  assert.equal(compareSelection(each, { kind: "lecture", id: labId }).miss.attended, 18);
  assert.equal(compareSelection(one, { kind: "lecture", id: labId }).miss.held, 25);
});
