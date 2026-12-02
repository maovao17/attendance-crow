export type Rule = "overall" | "subject" | "both";
export type Subject = { id: string; name: string; code: string; attended: number; held: number; target: number; color: string };
export type Slot = { id: string; weekday: number; subjectId: string; start: string; end: string; review?: string; spanPeriods?: number; timeOptions?: { start: string; end: string }[] };
export type ExtraClass = { id: string; subjectId: string; start: string; end: string };
export type DayEdit = { holiday?: boolean; halfDay?: boolean; cancelled?: string[]; extras?: ExtraClass[] };
export type PlanInput = { asOf: string; lastDate: string; rule: Rule; overallTarget: number; overallRecord?: { attended: number; held: number }; sessionCounting?: "one" | "each"; subjects: Subject[]; slots: Slot[]; edits: Record<string, DayEdit> };
export type Lecture = { id: string; date: string; subjectId: string; start: string; end: string; extra: boolean; units: number };
export type Preview = { lectureIds: string[]; dates: string[] };
export type SubjectResult = { id: string; name: string; attended: number; held: number; remaining: number; available: number; required: number; finalPercent: number; target: number; possible: boolean };
export type PlanResult = { lectures: Lecture[]; missedIds: string[]; remaining: number; available: number; required: number; possible: boolean; recovered: boolean; recoveryDate: string | null; consecutiveNeeded: number | null; currentPercent: number; highestPercent: number; subjectResults: SubjectResult[]; activeTargetsMetNow: boolean };
export type Selection = { kind: "lecture"; id: string } | { kind: "day"; date: string };
export type ScenarioResult = { attended: number; held: number; percent: number; required: number; available: number; possible: boolean; recoveryDate: string | null; consecutiveNeeded: number | null; highestPercent: number; limiting: string[]; subjectPercents: { id: string; name: string; percent: number; highestPercent: number; target: number }[] };
export type Comparison = { date: string; affected: Lecture[]; intervening: number; attend: ScenarioResult; miss: ScenarioResult };

const DAY_MS = 86_400_000;

export function parseDay(value: string): Date {
  return new Date(`${value}T12:00:00.000Z`);
}

export function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(value: string, amount: number): string {
  return dayString(new Date(parseDay(value).getTime() + amount * DAY_MS));
}

export function localToday(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function percent(attended: number, held: number): number {
  return held > 0 ? (attended / held) * 100 : 0;
}

export function requiredToFinish(attended: number, held: number, remaining: number, target: number): number {
  return Math.max(0, Math.ceil((target / 100) * (held + remaining) - attended - 1e-9));
}

export function getLectures(input: PlanInput): Lecture[] {
  if (!input.asOf || !input.lastDate || input.lastDate <= input.asOf) return [];
  const validSubjects = new Set(input.subjects.map((subject) => subject.id));
  const result: Lecture[] = [];
  const last = parseDay(input.lastDate).getTime();
  for (let time = parseDay(addDays(input.asOf, 1)).getTime(); time <= last; time += DAY_MS) {
    const date = dayString(new Date(time));
    const edit = input.edits[date] ?? {};
    if (edit.holiday) continue;
    const weekday = new Date(time).getUTCDay();
    for (const slot of input.slots) {
      if (slot.weekday !== weekday || !validSubjects.has(slot.subjectId)) continue;
      if (edit.halfDay && slot.start >= "12:00") continue;
      if (edit.cancelled?.includes(slot.id)) continue;
      result.push({ id: `${date}:${slot.id}`, date, subjectId: slot.subjectId, start: slot.start, end: slot.end, extra: false, units: input.sessionCounting === "each" ? slot.spanPeriods ?? 1 : 1 });
    }
    for (const extra of edit.extras ?? []) {
      if (!validSubjects.has(extra.subjectId)) continue;
      if (edit.halfDay && extra.start >= "12:00") continue;
      result.push({ id: `${date}:${extra.id}`, date, subjectId: extra.subjectId, start: extra.start, end: extra.end, extra: true, units: 1 });
    }
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

function units(lectures: Lecture[]): number { return lectures.reduce((total, lecture) => total + lecture.units, 0); }

function meetsTargets(input: PlanInput, attended: Map<string, number>, held: Map<string, number>, offsetAttended = 0, offsetHeld = 0): boolean {
  const totalAttended = [...attended.values()].reduce((a, b) => a + b, offsetAttended);
  const totalHeld = [...held.values()].reduce((a, b) => a + b, offsetHeld);
  const overallMet = totalHeld > 0 && percent(totalAttended, totalHeld) + 1e-9 >= input.overallTarget;
  const subjectsMet = input.subjects.every((subject) => {
    const count = held.get(subject.id) ?? 0;
    return count > 0 && percent(attended.get(subject.id) ?? 0, count) + 1e-9 >= subject.target;
  });
  return input.rule === "overall" ? overallMet : input.rule === "subject" ? subjectsMet : overallMet && subjectsMet;
}

export function calculatePlan(input: PlanInput, preview: Preview = { lectureIds: [], dates: [] }): PlanResult {
  const lectures = getLectures(input);
  const previewIds = new Set(preview.lectureIds);
  const previewDates = new Set(preview.dates);
  const missedIds = lectures.filter((lecture) => previewIds.has(lecture.id) || previewDates.has(lecture.date)).map((lecture) => lecture.id);
  const missed = new Set(missedIds);
  const attended = new Map(input.subjects.map((subject) => [subject.id, subject.attended]));
  const held = new Map(input.subjects.map((subject) => [subject.id, subject.held]));
  const subjectAttended = input.subjects.reduce((sum, subject) => sum + subject.attended, 0);
  const subjectHeld = input.subjects.reduce((sum, subject) => sum + subject.held, 0);
  const currentAttended = input.rule === "overall" && input.overallRecord ? input.overallRecord.attended : subjectAttended;
  const currentHeld = input.rule === "overall" && input.overallRecord ? input.overallRecord.held : subjectHeld;
  const offsetAttended = currentAttended - subjectAttended;
  const offsetHeld = currentHeld - subjectHeld;
  const counts = new Map(input.subjects.map((subject) => [subject.id, { remaining: 0, available: 0 }]));
  for (const lecture of lectures) {
    const count = counts.get(lecture.subjectId);
    if (!count) continue;
    count.remaining += lecture.units;
    if (!missed.has(lecture.id)) count.available += lecture.units;
  }
  const subjectResults = input.subjects.map((subject) => {
    const { remaining, available } = counts.get(subject.id) ?? { remaining: 0, available: 0 };
    const required = requiredToFinish(subject.attended, subject.held, remaining, subject.target);
    return { id: subject.id, name: subject.name, attended: subject.attended, held: subject.held, remaining, available, required, finalPercent: percent(subject.attended + available, subject.held + remaining), target: subject.target, possible: required <= available };
  });
  const remaining = units(lectures);
  const available = units(lectures.filter((lecture) => !missed.has(lecture.id)));
  const overallRequired = requiredToFinish(currentAttended, currentHeld, remaining, input.overallTarget);
  const subjectRequired = subjectResults.reduce((sum, subject) => sum + subject.required, 0);
  const required = input.rule === "overall" ? overallRequired : input.rule === "subject" ? subjectRequired : Math.max(overallRequired, subjectRequired);
  const overallPossible = overallRequired <= available;
  const subjectsPossible = subjectResults.every((subject) => subject.possible);
  const possible = input.rule === "overall" ? overallPossible : input.rule === "subject" ? subjectsPossible : overallPossible && subjectsPossible && required <= available;
  const activeTargetsMetNow = meetsTargets(input, attended, held, offsetAttended, offsetHeld);
  const lastMissIndex = lectures.findLastIndex((lecture) => missed.has(lecture.id));
  let recoveryDate: string | null = lastMissIndex < 0 && activeTargetsMetNow ? input.asOf : null;
  let consecutiveNeeded: number | null = lastMissIndex < 0 && activeTargetsMetNow ? 0 : null;
  let attendedSinceLastMiss = 0;
  for (let index = 0; index < lectures.length; index++) {
    const lecture = lectures[index];
    held.set(lecture.subjectId, (held.get(lecture.subjectId) ?? 0) + lecture.units);
    if (!missed.has(lecture.id)) {
      attended.set(lecture.subjectId, (attended.get(lecture.subjectId) ?? 0) + lecture.units);
      if (index > lastMissIndex) attendedSinceLastMiss += lecture.units;
    }
    if (index >= lastMissIndex && recoveryDate === null && meetsTargets(input, attended, held, offsetAttended, offsetHeld)) {
      recoveryDate = lecture.date;
      consecutiveNeeded = attendedSinceLastMiss;
    }
  }
  return {
    lectures, missedIds, remaining, available, required, possible,
    recovered: recoveryDate !== null, recoveryDate, consecutiveNeeded,
    currentPercent: percent(currentAttended, currentHeld),
    highestPercent: percent(currentAttended + available, currentHeld + remaining),
    subjectResults, activeTargetsMetNow,
  };
}

export function compareSelection(input: PlanInput, selection: Selection): Comparison | null {
  const lectures = getLectures(input);
  const cutoff = selection.kind === "day"
    ? lectures.findLastIndex((lecture) => lecture.date === selection.date)
    : lectures.findIndex((lecture) => lecture.id === selection.id);
  if (cutoff < 0) return null;
  const date = lectures[cutoff].date;
  const affected = lectures.filter((lecture) => selection.kind === "day" ? lecture.date === selection.date : lecture.id === selection.id);
  const affectedIds = new Set(affected.map((lecture) => lecture.id));
  const beforeAndAt = lectures.slice(0, cutoff + 1);
  const later = lectures.slice(cutoff + 1);

  function scenario(miss: boolean): ScenarioResult {
    const attended = new Map(input.subjects.map((subject) => [subject.id, subject.attended]));
    const held = new Map(input.subjects.map((subject) => [subject.id, subject.held]));
    const initialSubjectAttended = input.subjects.reduce((sum, subject) => sum + subject.attended, 0);
    const initialSubjectHeld = input.subjects.reduce((sum, subject) => sum + subject.held, 0);
    const initialAttended = input.rule === "overall" && input.overallRecord ? input.overallRecord.attended : initialSubjectAttended;
    const initialHeld = input.rule === "overall" && input.overallRecord ? input.overallRecord.held : initialSubjectHeld;
    const offsetAttended = initialAttended - initialSubjectAttended;
    const offsetHeld = initialHeld - initialSubjectHeld;
    let totalAttended = initialAttended;
    let totalHeld = initialHeld;
    for (const lecture of beforeAndAt) {
      held.set(lecture.subjectId, (held.get(lecture.subjectId) ?? 0) + lecture.units);
      totalHeld += lecture.units;
      if (!miss || !affectedIds.has(lecture.id)) {
        attended.set(lecture.subjectId, (attended.get(lecture.subjectId) ?? 0) + lecture.units);
        totalAttended += lecture.units;
      }
    }
    const remainingBySubject = new Map(input.subjects.map((subject) => [subject.id, units(later.filter((lecture) => lecture.subjectId === subject.id))]));
    const subjectNeeds = input.subjects.map((subject) => {
      const remaining = remainingBySubject.get(subject.id) ?? 0;
      const a = attended.get(subject.id) ?? 0;
      const h = held.get(subject.id) ?? 0;
      return { name: subject.name, id: subject.id, required: requiredToFinish(a, h, remaining, subject.target), remaining };
    });
    const laterUnits = units(later);
    const overallRequired = requiredToFinish(totalAttended, totalHeld, laterUnits, input.overallTarget);
    const subjectRequired = subjectNeeds.reduce((sum, subject) => sum + subject.required, 0);
    const required = input.rule === "overall" ? overallRequired : input.rule === "subject" ? subjectRequired : Math.max(overallRequired, subjectRequired);
    const constraints = [
      ...(input.rule !== "subject" ? [{ name: "Overall rule", slack: laterUnits - overallRequired }] : []),
      ...(input.rule !== "overall" ? subjectNeeds.map((subject) => ({ name: subject.name, slack: subject.remaining - subject.required })) : []),
    ];
    const smallestSlack = Math.min(...constraints.map((constraint) => constraint.slack));
    const limiting = constraints.filter((constraint) => constraint.slack === smallestSlack).map((constraint) => constraint.name);
    const possible = constraints.every((constraint) => constraint.slack >= 0) && required <= laterUnits;
    let recoveryDate: string | null = meetsTargets(input, attended, held, offsetAttended, offsetHeld) ? date : null;
    let consecutiveNeeded: number | null = recoveryDate ? 0 : null;
    for (let index = 0; index < later.length && recoveryDate === null; index++) {
      const lecture = later[index];
      attended.set(lecture.subjectId, (attended.get(lecture.subjectId) ?? 0) + lecture.units);
      held.set(lecture.subjectId, (held.get(lecture.subjectId) ?? 0) + lecture.units);
      if (meetsTargets(input, attended, held, offsetAttended, offsetHeld)) {
        recoveryDate = lecture.date;
        consecutiveNeeded = units(later.slice(0, index + 1));
      }
    }
    return {
      attended: totalAttended, held: totalHeld, percent: percent(totalAttended, totalHeld),
      required, available: laterUnits, possible, recoveryDate, consecutiveNeeded,
      highestPercent: percent(totalAttended + laterUnits, totalHeld + laterUnits), limiting,
      subjectPercents: input.subjects.map((subject) => {
        const pointAttended = subject.attended + units(beforeAndAt.filter((lecture) => lecture.subjectId === subject.id && (!miss || !affectedIds.has(lecture.id))));
        const pointHeld = subject.held + units(beforeAndAt.filter((lecture) => lecture.subjectId === subject.id));
        const remaining = remainingBySubject.get(subject.id) ?? 0;
        return { id: subject.id, name: subject.name, percent: percent(pointAttended, pointHeld), highestPercent: percent(pointAttended + remaining, pointHeld + remaining), target: subject.target };
      }),
    };
  }

  return { date, affected, intervening: units(beforeAndAt.filter((lecture) => !affectedIds.has(lecture.id))), attend: scenario(false), miss: scenario(true) };
}

export function samplePlan(today = localToday()): PlanInput {
  const subjects: Subject[] = [
    { id: "math", name: "Mathematics", code: "MAT 201", attended: 5, held: 7, target: 75, color: "#dbe7ef" },
    { id: "physics", name: "Physics", code: "PHY 204", attended: 4, held: 6, target: 75, color: "#e5e5d8" },
    { id: "cs", name: "Computer Science", code: "CSE 202", attended: 6, held: 8, target: 75, color: "#e3e0ed" },
    { id: "english", name: "English", code: "ENG 203", attended: 3, held: 4, target: 75, color: "#f0e4d9" },
  ];
  const definitions: [number, string, string, string][] = [
    [1, "math", "09:00", "09:50"], [1, "physics", "10:00", "10:50"], [1, "cs", "11:00", "11:50"], [1, "english", "14:00", "14:50"],
    [2, "cs", "09:00", "09:50"], [2, "math", "10:00", "10:50"], [2, "english", "11:00", "11:50"],
    [3, "physics", "09:00", "09:50"], [3, "cs", "10:00", "10:50"], [3, "math", "14:00", "14:50"],
    [4, "english", "09:00", "09:50"], [4, "physics", "10:00", "10:50"], [4, "math", "11:00", "11:50"],
    [5, "cs", "09:00", "09:50"], [5, "english", "10:00", "10:50"], [5, "physics", "11:00", "11:50"],
  ];
  return { asOf: today, lastDate: addDays(today, 26), rule: "both", overallTarget: 75, subjects, slots: definitions.map(([weekday, subjectId, start, end], index) => ({ id: `slot-${index}`, weekday, subjectId, start, end })), edits: {} };
}
