import type { Slot, Subject } from "./planner";

export function canConfirmTimetable(subjects: Subject[], slots: Slot[], notes: string[], acknowledged: boolean): boolean {
  if (!subjects.length || !slots.length || subjects.some((subject) => !subject.name.trim())) return false;
  if (slots.some((slot) => slot.end <= slot.start || !subjects.some((subject) => subject.id === slot.subjectId))) return false;
  return acknowledged || (!notes.length && !slots.some((slot) => !!slot.review));
}
