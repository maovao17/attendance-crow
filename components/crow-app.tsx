"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import Brand from "./brand";
import TimetableReview from "./timetable-review";
import RecordSetup from "./record-setup";
import Forecast from "./forecast";
import CropRetry from "./crop-retry";
import { addDays, localToday, type PlanInput } from "@/lib/planner";
import type { ImportedTimetable } from "@/lib/timetable-import";

const SAVE_KEY = "attendance-crow-semester-v1";
const OLD_KEY = "attendencer-plan-v1";
type Phase = "landing" | "review" | "setup" | "forecast";

function emptyPlan(): PlanInput {
  const today = localToday();
  return { asOf: today, lastDate: addDays(today, 35), rule: "overall", overallTarget: 75, overallRecord: { attended: 0, held: 0 }, subjects: [], slots: [], edits: {} };
}
function validPlan(value: unknown): value is PlanInput {
  if (!value || typeof value !== "object") return false;
  const plan = value as Partial<PlanInput>;
  return !!plan.asOf && !!plan.lastDate && Array.isArray(plan.subjects) && Array.isArray(plan.slots) && !!plan.edits;
}

export default function CrowApp({ importer }: { importer?: (file: File) => Promise<ImportedTimetable> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadInputId = useId();
  const [phase, setPhase] = useState<Phase>("landing");
  const [plan, setPlan] = useState<PlanInput | null>(null);
  const [savedPlan, setSavedPlan] = useState<PlanInput | null>(null);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cropStatus, setCropStatus] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<string[]>([]);
  const [reviewReturn, setReviewReturn] = useState<"setup" | "forecast">("setup");
  const [confirmedPhase, setConfirmedPhase] = useState<"setup" | "forecast" | null>(null);
  const [uploadImageUrl, setUploadImageUrl] = useState<string | null>(null);
  const [planImageUrl, setPlanImageUrl] = useState<string | null>(null);
  const sourceUrl = useRef<string | null>(null);
  const sourceFileName = useRef<string | null>(null);
  const objectUrls = useRef<string[]>([]);

  useEffect(() => () => { for (const url of objectUrls.current) URL.revokeObjectURL(url); }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SAVE_KEY) ?? window.localStorage.getItem(OLD_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (validPlan(parsed)) setSavedPlan(parsed);
      }
    } catch { /* One-time use still works if storage is blocked. */ }
  }, []);

  async function handleFile(file?: File, fromCrop = false) {
    if (!file) return;
    if (!fromCrop) {
      sourceUrl.current = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
      if (sourceUrl.current) objectUrls.current.push(sourceUrl.current);
      sourceFileName.current = file.name;
      setUploadImageUrl(sourceUrl.current);
      setCropStatus("");
    }
    setLoading(true);
    if (fromCrop) setCropStatus("Reading selected area…");
    else setError("");
    try {
      const readFile = importer ?? (await import("@/lib/read-timetable")).importTimetable;
      const imported = await readFile(file);
      setError(""); setCropStatus("");
      const fresh = emptyPlan();
      setPlan({ ...fresh, subjects: imported.subjects, slots: imported.slots });
      setFileName(sourceFileName.current ?? file.name);
      setPlanImageUrl(sourceUrl.current);
      setReviewNotes(imported.notes);
      setReviewReturn("setup");
      setConfirmedPhase(null);
      setSaved(false);
      setPhase("review");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "We couldn’t read this file. Try another or enter it manually.";
      if (fromCrop) setCropStatus(/weekday|time header|time range|no readable/i.test(message) ? "Include the weekday names and times in your selection." : message);
      else setError(message);
    } finally {
      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }
  function startManual() { setPlan(emptyPlan()); setFileName(null); setPlanImageUrl(null); setReviewNotes([]); setReviewReturn("setup"); setConfirmedPhase(null); setSaved(false); setError(""); setPhase("review"); }
  function resume() { if (!savedPlan) return; setPlan(savedPlan); setConfirmedPhase("forecast"); setSaved(true); setPhase("forecast"); }
  function updatePlan(next: PlanInput) { setPlan(next); setSaved(false); }
  function save() {
    if (!plan) return;
    try { window.localStorage.setItem(SAVE_KEY, JSON.stringify(plan)); setSavedPlan(plan); setSaved(true); }
    catch { window.alert("This browser couldn’t save the semester. The one-time forecast still works."); }
  }

  return <div className="min-h-screen bg-[#f8f6ef] text-[#292e2f]"><header className="border-b border-[#dedfd9] bg-[#faf8f2]"><div className="mx-auto flex max-w-[980px] items-center justify-between px-5 py-4 sm:px-8"><Brand />{phase !== "landing" && <button type="button" className="text-xs font-medium text-[#697377] hover:text-[#2753cc]" onClick={() => setPhase("landing")}>Start again</button>}</div></header>
    <input id={uploadInputId} ref={inputRef} className="upload-input sr-only" type="file" accept="image/*,application/pdf,.pdf" aria-label="Upload timetable photo or PDF" disabled={loading} onChange={(event) => handleFile(event.target.files?.[0])} />
    {phase === "landing" && <main className="mx-auto flex min-h-[calc(100vh-80px)] max-w-[720px] flex-col items-center justify-center px-5 pb-24 text-center">
      <h1 className="max-w-[610px] text-[42px] font-semibold leading-[1.08] tracking-[-0.07em] sm:text-[58px]">What happens if I miss class?</h1>
      <p className="mt-5 max-w-[490px] text-[15px] leading-7 text-[#667075]">Upload your timetable, add your attendance record, and see how one missed lecture or day changes your path to the target.</p>
      <label htmlFor={uploadInputId} aria-disabled={loading} className="upload-label primary-button mt-9 cursor-pointer !px-6 !py-3.5 text-[15px] aria-disabled:cursor-not-allowed aria-disabled:opacity-45"><Upload size={18} aria-hidden="true" /><span aria-live="polite">{loading ? "Reading your timetable…" : "Upload my timetable"}</span></label>
      <p className="mt-3 text-xs tracking-[0.015em] text-[#7c8589]">Photo or PDF · Free · No signup</p>
      {error && <div role="alert" className="mt-6 w-full max-w-[500px] rounded-lg border border-[#ead0c7] bg-[#fff7f2] p-4 text-left text-sm leading-6 text-[#8d4d3d]"><strong>Couldn’t import the timetable.</strong><br />{error}<div className="mt-3 flex gap-4"><label htmlFor={uploadInputId} className="cursor-pointer font-semibold underline">Try another file</label><button type="button" className="font-semibold underline" onClick={startManual}>Enter manually</button></div></div>}
      {error && uploadImageUrl && <CropRetry key={uploadImageUrl} src={uploadImageUrl} loading={loading} status={cropStatus} onRetry={(file) => handleFile(file, true)} />}
      {!error && <button type="button" className="mt-8 text-xs font-medium text-[#687479] underline underline-offset-4 hover:text-[#2753cc]" onClick={startManual}>Enter timetable manually</button>}
      {confirmedPhase && plan && <button type="button" className="mt-5 text-xs font-medium text-[#687479] underline underline-offset-4 hover:text-[#2753cc]" onClick={() => { setError(""); setPhase(confirmedPhase); }}>Continue current timetable</button>}
      {savedPlan && <button type="button" className="mt-5 text-xs font-medium text-[#687479] underline underline-offset-4 hover:text-[#2753cc]" onClick={resume}>Continue a semester saved on this device</button>}
    </main>}
    {phase === "review" && plan && <TimetableReview subjects={plan.subjects} slots={plan.slots} fileName={fileName} sourceImageUrl={planImageUrl} notes={reviewNotes} sessionCounting={plan.sessionCounting} onSessionCounting={(sessionCounting) => updatePlan({ ...plan, sessionCounting })} onChange={(subjects, slots) => updatePlan({ ...plan, subjects, slots })} onConfirm={() => { setConfirmedPhase(reviewReturn); setPhase(reviewReturn); }} onBack={() => setPhase(reviewReturn === "forecast" ? "forecast" : "landing")} />}
    {phase === "setup" && plan && <RecordSetup plan={plan} onChange={updatePlan} onBack={() => { setReviewReturn("setup"); setPhase("review"); }} onContinue={() => { setConfirmedPhase("forecast"); setPhase("forecast"); }} />}
    {phase === "forecast" && plan && <Forecast plan={plan} saved={saved} onChange={updatePlan} onEditTimetable={() => { setReviewReturn("forecast"); setPhase("review"); }} onEditRecord={() => setPhase("setup")} onSave={save} />}
  </div>;
}
