import type { Slot, Subject } from "./planner";

export type ImportedTimetable = { subjects: Subject[]; slots: Slot[]; sourceText: string; notes: string[] };

const dayNames: Record<string, number> = {
  mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5,
  sat: 6, saturday: 6, sun: 0, sunday: 0,
};
const dayPattern = /\b(?:monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)\b/gi;
const timePattern = /(\d{1,2}(?::|\.)\d{2}|\d{1,2})\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2}(?::|\.)\d{2}|\d{1,2})\s*(am|pm)?/i;
const palette = ["#dbe7ef", "#e5e5d8", "#e3e0ed", "#f0e4d9", "#dce9e3", "#f2dfdf"];

function time24(raw: string, meridiem?: string): string | null {
  const [hours, minutes = "0"] = raw.replace(".", ":").split(":");
  let hour = Number(hours);
  const minute = Number(minutes);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute > 59) return null;
  if (meridiem) hour = (hour % 12) + (meridiem.toLowerCase() === "pm" ? 12 : 0);
  else if (hour >= 1 && hour <= 6) hour += 12;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseTimeRange(text: string): { start: string; end: string } | null {
  const match = text.match(timePattern);
  if (!match) return null;
  let start = time24(match[1], match[2] || match[4]);
  const end = time24(match[3], match[4] || match[2]);
  // In a range such as “11:30–12:30 PM”, the suffix belongs to the end;
  // the first time is 11:30 AM when carrying PM back would reverse the range.
  if (start && end && end <= start && !match[2] && match[4]) start = time24(match[1], match[4].toLowerCase() === "pm" ? "am" : "pm");
  return start && end && end > start ? { start, end } : null;
}

export function parseWeekday(text: string): number | null {
  const match = text.match(dayPattern);
  return match?.length ? dayNames[match[0].toLowerCase()] : null;
}

export function makeTimetable(entries: { weekday: number; start: string; end: string; name: string; review?: string; spanPeriods?: number; timeOptions?: { start: string; end: string }[] }[], sourceText: string, notes: string[] = []): ImportedTimetable {
  const uniqueEntries = [...new Map(entries.map((entry) => [`${entry.weekday}|${entry.start}|${entry.end}|${entry.name.toLowerCase()}`, entry])).values()];
  const names = [...new Map(uniqueEntries.map((entry) => [entry.name.toLowerCase(), entry.name])).values()];
  const subjects: Subject[] = names.map((name, index) => ({ id: `import-subject-${index}`, name, code: name, attended: 0, held: 0, target: 75, color: palette[index % palette.length] }));
  const subjectIdByName = new Map(subjects.map((subject) => [subject.name.toLowerCase(), subject.id]));
  const slots: Slot[] = uniqueEntries.map((entry, index) => ({ id: `import-slot-${index}`, weekday: entry.weekday, start: entry.start, end: entry.end, subjectId: subjectIdByName.get(entry.name.toLowerCase())!, ...(entry.review ? { review: entry.review } : {}), ...(entry.spanPeriods ? { spanPeriods: entry.spanPeriods } : {}), ...(entry.timeOptions ? { timeOptions: entry.timeOptions } : {}) }));
  return { subjects, slots, sourceText, notes };
}

export function mergeTimetables(parts: ImportedTimetable[]): ImportedTimetable {
  const entries = parts.flatMap((part) => part.slots.map((slot) => ({
    weekday: slot.weekday, start: slot.start, end: slot.end,
    name: part.subjects.find((subject) => subject.id === slot.subjectId)?.name ?? "Unknown subject",
    ...(slot.review ? { review: slot.review } : {}),
    ...(slot.spanPeriods ? { spanPeriods: slot.spanPeriods } : {}),
    ...(slot.timeOptions ? { timeOptions: slot.timeOptions } : {}),
  })));
  return makeTimetable(entries, parts.map((part) => part.sourceText).join("\n"), [...new Set(parts.flatMap((part) => part.notes))]);
}

function subjectName(raw: string): string {
  return raw.replace(/\b(?:room|rm|hall)\s*[-:#]?\s*[a-z]?\d+\b/gi, "")
    .replace(/^[\s:|,;\-–—]+|[\s:|,;\-–—]+$/g, "")
    .replace(/\s{2,}/g, " ").trim();
}

export function parseTimetableText(text: string): ImportedTimetable {
  const entries: { weekday: number; start: string; end: string; name: string }[] = [];
  let currentDay: number | null = null;
  let gridDays: number[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const matches = [...line.matchAll(dayPattern)];
    if (matches.length > 1 && !timePattern.test(line)) {
      gridDays = matches.map((match) => dayNames[match[0].toLowerCase()]);
      currentDay = null;
      continue;
    }
    if (matches.length === 0 && gridDays.length > 1) {
      const range = line.match(timePattern);
      if (range) {
        const cells = line.replace(range[0], "").replace(/^[\s|,;]+|[\s|,;]+$/g, "").split(/\s*\|\s*|\t+|\s{2,}/).map(subjectName);
        const start = time24(range[1], range[2] || range[4]);
        const end = time24(range[3], range[4] || range[2]);
        if (start && end && end > start && cells.length === gridDays.length) {
          cells.forEach((name, index) => {
            if (name && !/^(?:break|lunch|recess|free|holiday|off)$/i.test(name)) entries.push({ weekday: gridDays[index], start, end, name });
          });
          continue;
        }
      }
    }
    const pieces = matches.length > 1
      ? matches.map((match, index) => line.slice(match.index, matches[index + 1]?.index ?? line.length).trim())
      : [line];
    for (const piece of pieces) {
      const dayMatch = piece.match(dayPattern);
      if (dayMatch?.length) currentDay = dayNames[dayMatch[0].toLowerCase()];
      if (currentDay === null) continue;
      const range = piece.match(timePattern);
      if (!range) continue;
      const start = time24(range[1], range[2] || range[4]);
      const end = time24(range[3], range[4] || range[2]);
      if (!start || !end || end <= start) continue;
      const name = subjectName(piece.replace(dayPattern, "").replace(range[0], ""));
      if (!name || /^(?:break|lunch|recess|free|holiday|off)$/i.test(name)) continue;
      entries.push({ weekday: currentDay, start, end, name });
    }
  }
  return makeTimetable(entries, text);
}
