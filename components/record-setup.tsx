"use client";

import { useMemo, useState } from "react";
import { addDays, getLectures, parseDay, percent, type PlanInput, type Subject } from "@/lib/planner";

type Status = "attended" | "missed" | "not-held";
type Props = { plan: PlanInput; onChange: (plan: PlanInput) => void; onBack: () => void; onContinue: () => void };

function number(value: string) { return Math.max(0, Math.floor(Number(value) || 0)); }
function dateLabel(value: string) { return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(parseDay(value)); }

export default function RecordSetup({ plan, onChange, onBack, onContinue }: Props) {
  const [method, setMethod] = useState<"counts" | "past">("counts");
  const [historyStart, setHistoryStart] = useState(addDays(plan.asOf, -13));
  const [historyDay, setHistoryDay] = useState(plan.asOf);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [historyConfirmed, setHistoryConfirmed] = useState(false);
  const pastLectures = useMemo(() => historyStart <= plan.asOf ? getLectures({ ...plan, asOf: addDays(historyStart, -1), lastDate: plan.asOf }) : [], [plan, historyStart]);
  const todayLectures = pastLectures.filter((lecture) => lecture.date === historyDay);
  const pastAttended = pastLectures.filter((lecture) => (statuses[lecture.id] ?? "attended") === "attended").reduce((sum, lecture) => sum + lecture.units, 0);
  const pastHeld = pastLectures.filter((lecture) => (statuses[lecture.id] ?? "attended") !== "not-held").reduce((sum, lecture) => sum + lecture.units, 0);

  const updateSubject = (id: string, patch: Partial<Subject>) => {
    onChange({ ...plan, subjects: plan.subjects.map((subject) => {
      if (subject.id !== id) return subject;
      const next = { ...subject, ...patch };
      next.attended = Math.min(next.attended, next.held);
      return next;
    }) });
  };
  const setStatus = (id: string, status: Status) => { setStatuses((current) => ({ ...current, [id]: status })); setHistoryConfirmed(false); };
  const setWholeDay = (status: Status) => { setStatuses((current) => ({ ...current, ...Object.fromEntries(todayLectures.map((lecture) => [lecture.id, status])) })); setHistoryConfirmed(false); };
  const confirmHistory = () => {
    const subjects = plan.subjects.map((subject) => ({
      ...subject,
      attended: pastLectures.filter((lecture) => lecture.subjectId === subject.id && (statuses[lecture.id] ?? "attended") === "attended").reduce((sum, lecture) => sum + lecture.units, 0),
      held: pastLectures.filter((lecture) => lecture.subjectId === subject.id && (statuses[lecture.id] ?? "attended") !== "not-held").reduce((sum, lecture) => sum + lecture.units, 0),
    }));
    onChange({ ...plan, subjects, overallRecord: { attended: pastAttended, held: pastHeld } });
    setHistoryConfirmed(true);
  };
  const overall = plan.overallRecord ?? { attended: plan.subjects.reduce((sum, subject) => sum + subject.attended, 0), held: plan.subjects.reduce((sum, subject) => sum + subject.held, 0) };

  return (
    <main className="mx-auto max-w-[760px] px-5 pb-20 pt-10 sm:px-8">
      <div className="kicker">STEP 2 OF 2 · YOUR COLLEGE RULE</div><h1 className="mt-3 text-[32px] font-semibold leading-tight tracking-[-0.06em] sm:text-[40px]">Just the numbers we need.</h1><p className="mt-2 max-w-[610px] text-sm leading-6 text-[#667075]">Choose the rule your college applies. Your timetable stays editable after this step.</p>
      <section className="sheet mt-8 p-5 sm:p-6"><h2 className="text-lg font-semibold">How is attendance checked?</h2><div className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-[#efefeb] p-1">{(["overall", "subject", "both"] as const).map((rule) => <button type="button" key={rule} className={`choice ${plan.rule === rule ? "selected" : ""}`} onClick={() => onChange({ ...plan, rule })}>{rule === "subject" ? "Per subject" : rule === "both" ? "Both" : "Overall"}</button>)}</div>{plan.rule === "both" && <p className="mt-3 text-xs text-[#7b8387]">You need to meet the overall target and every subject target.</p>}{plan.rule !== "subject" && <label className="label-field mt-5 max-w-[180px]"><span>Overall target</span><div className="relative"><input className="field w-full pr-8" type="number" min="1" max="100" value={plan.overallTarget} onChange={(event) => onChange({ ...plan, overallTarget: Math.max(1, Math.min(100, number(event.target.value))) })} /><span className="absolute right-3 top-2 text-[#8e9698]">%</span></div></label>}</section>

      <section className="sheet mt-5 p-5 sm:p-6"><h2 className="text-lg font-semibold">When do the numbers apply?</h2><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="label-field"><span>Attendance counted through</span><input className="field" type="date" value={plan.asOf} max={addDays(plan.lastDate, -1)} onChange={(event) => { if (event.target.value && event.target.value < plan.lastDate) { onChange({ ...plan, asOf: event.target.value }); setHistoryDay(event.target.value); setHistoryConfirmed(false); } }} /></label><label className="label-field"><span>Last teaching date</span><input className="field" type="date" value={plan.lastDate} min={addDays(plan.asOf, 1)} onChange={(event) => { if (event.target.value && event.target.value > plan.asOf) onChange({ ...plan, lastDate: event.target.value }); }} /></label></div><p className="mt-3 text-xs leading-5 text-[#7d8588]">We forecast from the day after your counted-through date. Holidays and cancelled periods will be removed later.</p></section>

      <section className="sheet mt-5 overflow-hidden"><div className="p-5 sm:p-6"><h2 className="text-lg font-semibold">How will you enter your record?</h2><div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-[#efefeb] p-1"><button type="button" className={`choice ${method === "counts" ? "selected" : ""}`} onClick={() => setMethod("counts")}>Enter counts</button><button type="button" className={`choice ${method === "past" ? "selected" : ""}`} onClick={() => setMethod("past")}>Mark past classes</button></div></div>
        {method === "counts" ? <div className="border-t border-[#e7e7e2] p-5 sm:p-6">{plan.rule === "overall" ? <div><p className="mb-4 text-sm text-[#677176]">One pair for all subjects combined.</p><div className="grid max-w-[320px] grid-cols-2 gap-3"><label className="label-field"><span>Attended</span><input className="field" type="number" min="0" max={overall.held} value={overall.attended} onChange={(event) => onChange({ ...plan, overallRecord: { ...overall, attended: Math.min(number(event.target.value), overall.held) } })} /></label><label className="label-field"><span>Held</span><input className="field" type="number" min="0" value={overall.held} onChange={(event) => { const held = number(event.target.value); onChange({ ...plan, overallRecord: { attended: Math.min(overall.attended, held), held } }); }} /></label></div></div> : <div className="space-y-0">{plan.subjects.map((subject) => <div key={subject.id} className="grid grid-cols-[minmax(0,1fr)_70px_70px_70px] items-end gap-2 border-b border-[#e8e8e4] py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_95px_95px_95px]"><div className="pb-2 text-sm font-medium">{subject.name}</div><label className="label-field"><span>Attended</span><input className="field" type="number" min="0" max={subject.held} value={subject.attended} onChange={(event) => updateSubject(subject.id, { attended: number(event.target.value) })} /></label><label className="label-field"><span>Held</span><input className="field" type="number" min="0" value={subject.held} onChange={(event) => updateSubject(subject.id, { held: number(event.target.value) })} /></label><label className="label-field"><span>Target %</span><input className="field" type="number" min="1" max="100" value={subject.target} onChange={(event) => updateSubject(subject.id, { target: Math.max(1, Math.min(100, number(event.target.value))) })} /></label></div>)}{plan.rule === "both" && <p className="mt-3 text-xs text-[#7b8387]">Overall attendance uses the total attended ÷ total held across all subjects.</p>}</div>}</div> : <div className="border-t border-[#e7e7e2] p-5 sm:p-6"><p className="text-sm leading-6 text-[#677176]">Select the past date range. Every listed period starts as “Attended”; change missed classes and periods that were not held, then confirm the totals.</p><div className="mt-4 grid grid-cols-2 gap-3"><label className="label-field"><span>From</span><input className="field" type="date" max={plan.asOf} value={historyStart} onChange={(event) => { setHistoryStart(event.target.value); setHistoryConfirmed(false); }} /></label><label className="label-field"><span>Review date</span><input className="field" type="date" min={historyStart} max={plan.asOf} value={historyDay} onChange={(event) => setHistoryDay(event.target.value)} /></label></div><div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-b border-[#e7e7e2] pb-3"><div><h3 className="text-sm font-semibold">{dateLabel(historyDay)}</h3><p className="text-xs text-[#80888b]">{todayLectures.length} scheduled periods</p></div><div className="flex flex-wrap gap-2"><button className="quiet-button !px-2 !py-1.5 text-xs" type="button" disabled={!todayLectures.length} onClick={() => setWholeDay("missed")}>Missed whole day</button><button className="quiet-button !px-2 !py-1.5 text-xs" type="button" disabled={!todayLectures.length} onClick={() => setWholeDay("not-held")}>Day not held</button></div></div><div className="max-h-[300px] overflow-auto">{todayLectures.map((lecture) => { const subject = plan.subjects.find((item) => item.id === lecture.subjectId); return <div key={lecture.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ededeb] py-3"><div className="text-sm"><span className="mr-2 tabular-nums text-[#838c8f]">{lecture.start}</span>{subject?.name}</div><select className="field !w-[120px]" aria-label={`${subject?.name} ${lecture.start} status`} value={statuses[lecture.id] ?? "attended"} onChange={(event) => setStatus(lecture.id, event.target.value as Status)}><option value="attended">Attended</option><option value="missed">Missed</option><option value="not-held">Not held</option></select></div>; })}{!todayLectures.length && <p className="py-5 text-sm text-[#899195]">No scheduled classes on this date.</p>}</div><div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-sm">Selected range: <strong>{pastAttended}/{pastHeld}</strong> · {percent(pastAttended, pastHeld).toFixed(1)}%</p><button type="button" className="quiet-button" disabled={!pastLectures.length} onClick={confirmHistory}>Use these counts</button></div>{historyConfirmed && <p className="mt-3 text-xs font-medium text-[#377050]">Counts confirmed from your past lecture choices.</p>}</div>}
      </section>
      <div className="mt-7 flex items-center justify-between gap-3"><button type="button" className="quiet-button" onClick={onBack}>Back to timetable</button><button type="button" className="primary-button" disabled={method === "past" && !historyConfirmed} onClick={onContinue}>See my forecast</button></div>
    </main>
  );
}
