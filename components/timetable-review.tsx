"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Slot, Subject } from "@/lib/planner";
import { canConfirmTimetable } from "@/lib/review";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const COLORS = ["#e2ebf5", "#eee9da", "#eae4f2", "#f0e4dd", "#deebe5", "#f3e2e1"];

type Props = {
  subjects: Subject[];
  slots: Slot[];
  fileName: string | null;
  sourceImageUrl?: string | null;
  notes: string[];
  sessionCounting?: "one" | "each";
  onSessionCounting: (value: "one" | "each") => void;
  onChange: (subjects: Subject[], slots: Slot[]) => void;
  onConfirm: () => void;
  onBack: () => void;
};

export default function TimetableReview({ subjects, slots, fileName, sourceImageUrl, notes, sessionCounting, onSessionCounting, onChange, onConfirm, onBack }: Props) {
  const [reviewedUnclear, setReviewedUnclear] = useState(false);
  const addSubject = () => {
    const id = `subject-${crypto.randomUUID()}`;
    onChange([...subjects, { id, name: "New subject", code: `SUB ${subjects.length + 1}`, attended: 0, held: 0, target: 75, color: COLORS[subjects.length % COLORS.length] }], slots);
  };
  const addPeriod = (weekday: number) => {
    if (!subjects.length) return;
    onChange(subjects, [...slots, { id: `slot-${crypto.randomUUID()}`, weekday, subjectId: subjects[0].id, start: "09:00", end: "09:50" }]);
  };
  const changeSlot = (id: string, patch: Partial<Slot>) => onChange(subjects, slots.map((slot) => slot.id === id ? { ...slot, ...patch } : slot));
  const hasInvalidPeriod = slots.some((slot) => slot.end <= slot.start || !subjects.some((subject) => subject.id === slot.subjectId));
  const uncertainCount = slots.filter((slot) => !!slot.review).length;
  const uncertainSlots = slots.filter((slot) => !!slot.review).sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  const mergedCount = slots.filter((slot) => (slot.spanPeriods ?? 1) > 1).length;

  return (
    <main className="mx-auto max-w-[880px] px-5 pb-20 pt-10 sm:px-8">
      <div className="mb-8"><div className="kicker">STEP 1 OF 2 · REVIEW TIMETABLE</div><h1 className="mt-3 text-[32px] font-semibold leading-tight tracking-[-0.06em] sm:text-[40px]">Is this your week?</h1><p className="mt-2 max-w-[600px] text-sm leading-6 text-[#667075]">{fileName ? `We found these periods in ${fileName}.` : "Build your weekly timetable here."} Check every subject and time before the forecast. The crow uses the attendance counting rule you choose below.</p></div>

      {sourceImageUrl && <details className="sheet mb-5 p-4 sm:p-5"><summary className="cursor-pointer text-sm font-semibold text-[#315cd0]">Compare with original image</summary><div className="mt-4 overflow-x-auto rounded border border-[#e4e5e1] bg-white"><img src={sourceImageUrl} alt="Original uploaded timetable" className="max-w-none" style={{ width: "max(100%, 950px)" }} /></div><a className="mt-3 inline-block text-xs font-medium text-[#315cd0] underline" href={sourceImageUrl} target="_blank" rel="noreferrer">Open image full size</a></details>}
      {(uncertainCount > 0 || notes.length > 0) && <section className="mb-5 rounded-xl border border-[#dfd2a9] bg-[#fffaf0] p-5 text-sm text-[#645c45]"><h2 className="font-semibold">Check the highlighted entries</h2><p className="mt-1 leading-6">We found {slots.length} weekly sessions. {uncertainCount} {uncertainCount === 1 ? "entry needs" : "entries need"} a check against the original. Keep what is right, correct the rest, and add anything missing.</p>{uncertainSlots.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{uncertainSlots.map((slot) => <li key={slot.id}><a className="inline-block rounded-full border border-[#d9c99c] px-3 py-1 text-xs font-medium text-[#6b571e] underline-offset-2 hover:underline" href={`#${slot.id}`}>{DAYS[slot.weekday]} {slot.start} · {subjects.find((subject) => subject.id === slot.subjectId)?.name}</a></li>)}</ul>}{notes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5">{notes.map((note, index) => <li key={`${note}-${index}`}>{note}</li>)}</ul>}</section>}
      {mergedCount > 0 && <fieldset className="sheet mb-5 p-5 sm:p-6"><legend className="text-lg font-semibold tracking-[-0.035em]">How does your college count long sessions?</legend><p className="mt-1 text-sm leading-6 text-[#667075]">We found {mergedCount} merged {mergedCount === 1 ? "session" : "sessions"}, including labs. Choose how a session spanning several printed periods counts toward attendance.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="flex cursor-pointer gap-3 rounded-lg border border-[#e4e5e1] bg-white p-3 text-sm"><input type="radio" name="session-counting" className="accent-[#315cd0]" checked={sessionCounting === "one"} onChange={() => onSessionCounting("one")} /><span><strong>One attendance mark</strong><br />The whole session counts once.</span></label><label className="flex cursor-pointer gap-3 rounded-lg border border-[#e4e5e1] bg-white p-3 text-sm"><input type="radio" name="session-counting" className="accent-[#315cd0]" checked={sessionCounting === "each"} onChange={() => onSessionCounting("each")} /><span><strong>One mark per printed period</strong><br />A three-period lab counts three times.</span></label></div></fieldset>}
      <section className="sheet mb-5 p-5 sm:p-6"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold tracking-[-0.035em]">Subjects</h2><button type="button" className="text-action" onClick={addSubject}><Plus size={15} /> Add subject</button></div><div className="mt-4 grid gap-2 sm:grid-cols-2">{subjects.map((subject) => <div key={subject.id} className="flex items-center gap-2 rounded-lg border border-[#e5e5e1] bg-white p-2"><span className="h-8 w-1.5 rounded-full" style={{ background: subject.color }} /><input className="field flex-1" aria-label="Subject name" value={subject.name} onChange={(event) => onChange(subjects.map((item) => item.id === subject.id ? { ...item, name: event.target.value, code: item.code === item.name ? event.target.value : item.code } : item), slots)} /><button type="button" className="icon-control" aria-label={`Remove ${subject.name}`} onClick={() => onChange(subjects.filter((item) => item.id !== subject.id), slots.filter((slot) => slot.subjectId !== subject.id))}><Trash2 size={16} /></button></div>)}</div>{!subjects.length && <p className="mt-3 text-sm text-[#7b8488]">Add a subject to begin.</p>}</section>

      <section className="sheet overflow-hidden">
        <div className="border-b border-[#e4e5e1] px-5 py-4 sm:px-6">
          <h2 className="text-lg font-semibold tracking-[-0.035em]">Weekly periods</h2>
          <p className="mt-1 text-xs text-[#798286]">Each row is one scheduled session. Add or remove classes before you confirm.</p>
        </div>
        {ORDER.map((weekday) => {
          const daySlots = slots.filter((slot) => slot.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start));
          return <div key={weekday} className="border-b border-[#e9e9e5] px-5 py-4 last:border-b-0 sm:px-6">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{DAYS[weekday]} <span className="ml-1 font-normal text-[#899297]">· {daySlots.length} sessions</span></h3>
              <button type="button" className="text-action" disabled={!subjects.length} onClick={() => addPeriod(weekday)}><Plus size={15} /> Add period</button>
            </div>
            {daySlots.length ? <div className="mt-3 space-y-2">{daySlots.map((slot) =>
              <div id={slot.id} key={slot.id} className={`scroll-mt-4 rounded-lg border p-2 ${slot.review ? "border-[#dfd2a9] bg-[#fffcf4]" : "border-[#e6e8e5] bg-white"}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_84px_84px_24px] items-center gap-1.5 sm:grid-cols-[minmax(0,1fr)_110px_110px_28px] sm:gap-3">
                  <select className="field min-w-0" aria-label={`${DAYS[weekday]} subject`} value={slot.subjectId} onChange={(event) => changeSlot(slot.id, { subjectId: event.target.value })}>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select>
                  <input className="field min-w-0 !px-1 text-[11px] sm:!px-2" type="time" aria-label="Start time" value={slot.start} onChange={(event) => changeSlot(slot.id, { start: event.target.value })} />
                  <input className="field min-w-0 !px-1 text-[11px] sm:!px-2" type="time" aria-label="End time" value={slot.end} onChange={(event) => changeSlot(slot.id, { end: event.target.value })} />
                  <button type="button" className="icon-control" aria-label="Remove period" onClick={() => onChange(subjects, slots.filter((item) => item.id !== slot.id))}><Trash2 size={15} /></button>
                </div>
                {(slot.spanPeriods ?? 1) > 1 && <p className="mt-2 text-[11px] text-[#697378]">One session spanning {slot.spanPeriods} printed periods · {sessionCounting === "each" ? `${slot.spanPeriods} attendance marks` : sessionCounting === "one" ? "1 attendance mark" : "Choose counting above"}</p>}
                {(slot.timeOptions?.length ?? 0) > 0 && <label className="mt-2 block text-[11px] text-[#846a32]">Time unclear? Choose a detected period <select className="field mt-1 w-full" value={`${slot.start}|${slot.end}`} onChange={(event) => { const option = slot.timeOptions?.find((item) => `${item.start}|${item.end}` === event.target.value); if (option) changeSlot(slot.id, option); }}><option value={`${slot.start}|${slot.end}`}>{slot.start}–{slot.end} (estimated)</option>{(slot.timeOptions ?? []).filter((item) => item.start !== slot.start || item.end !== slot.end).map((item) => <option key={`${item.start}-${item.end}`} value={`${item.start}|${item.end}`}>{item.start}–{item.end}</option>)}</select></label>}
                {slot.review && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] leading-4 text-[#846a32]"><span><strong>Needs review:</strong> {slot.review}</span><button type="button" className="font-semibold underline underline-offset-2" onClick={() => onChange(subjects, slots.map((item) => item.id === slot.id ? { ...item, review: undefined } : item))}>Mark checked</button></div>}
              </div>
            )}</div> : <p className="mt-2 text-xs text-[#a0a6a8]">No classes</p>}
          </div>;
        })}
      </section>
      {hasInvalidPeriod && <p className="mt-4 text-sm text-[#a1483e]">Each period needs an end time after its start time.</p>}
      {(uncertainCount > 0 || notes.length > 0) && <label className="mt-5 flex items-start gap-2 text-sm leading-5 text-[#4e5a5d]"><input type="checkbox" className="mt-1 accent-[#315cd0]" checked={reviewedUnclear} onChange={(event) => setReviewedUnclear(event.target.checked)} /><span>I checked the highlighted periods and any missing cells against my original timetable.</span></label>}
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3"><button type="button" className="quiet-button" onClick={onBack}>Back</button><button type="button" className="primary-button" disabled={!canConfirmTimetable(subjects, slots, notes, reviewedUnclear) || (mergedCount > 0 && !sessionCounting)} onClick={onConfirm}>Confirm timetable</button></div>
    </main>
  );
}
