import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { JSDOM } from "jsdom";
import { extractGridTimetable } from "../lib/grid-timetable.ts";
import { parseTimetableText } from "../lib/timetable-import.ts";
import { importTimetable } from "../lib/read-timetable.ts";

const directory = new URL("../test-inputs/", import.meta.url);
const fixture = existsSync(new URL("1650.jpg", directory)) ? "1650.jpg" : existsSync(directory) ? readdirSync(directory).find((name) => name.startsWith("Screenshot ") && /\.png$/i.test(name)) : null;
(URL as any).createObjectURL = () => "blob:local-timetable-photo";
(URL as any).revokeObjectURL = () => {};

test("original file follows Upload my timetable → reviewed days → attendance setup", { skip: !fixture }, async () => {
  const path = fileURLToPath(new URL(fixture!, directory));
  const bytes = await readFile(path);
  const { data, info } = await sharp(path).grayscale().raw().toBuffer({ resolveWithObject: true });
  const worker = await createWorker("eng", 1, { langPath: new URL("../public/ocr/", import.meta.url).pathname, cacheMethod: "none" });
  await worker.setParameters({ tessedit_pageseg_mode: "7" });
  let grid;
  try {
    grid = await extractGridTimetable({ width: info.width, height: info.height, data, channels: 1 }, async (crop) => {
      const image = await sharp(path).extract(crop).resize({ width: crop.width * 5, height: crop.height * 5 }).png().toBuffer();
      const result = await worker.recognize(image);
      return { text: result.data.text.trim(), confidence: result.data.confidence };
    });
  } finally { await worker.terminate(); }
  assert.ok(grid);

  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, screen, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: CrowApp } = await import("../components/crow-app.tsx");
  let receivedFile = "";
  let imports = 0;
  try {
    render(<CrowApp importer={async (file) => {
      receivedFile = file.name;
      imports += 1;
      return importTimetable(file, { photo: async () => ({ grid, text: parseTimetableText("") }) });
    }} />);
    const input = screen.getByLabelText("Upload timetable photo or PDF") as HTMLInputElement;
    const visibleUpload = screen.getByText("Upload my timetable").closest("label") as HTMLLabelElement;
    assert.equal(visibleUpload.tagName, "LABEL");
    assert.equal(visibleUpload.htmlFor, input.id);
    let nativeClicks = 0;
    input.addEventListener("click", () => { nativeClicks += 1; });
    fireEvent.click(visibleUpload);
    fireEvent.click(visibleUpload); // Cancel the first picker and try again.
    assert.equal(nativeClicks, 2);
    const selectedFile = new dom.window.File([bytes], fixture!, { type: fixture?.endsWith("jpg") ? "image/jpeg" : "image/png" });
    fireEvent.change(input, { target: { files: [selectedFile] } });
    await screen.findByText("Is this your week?");
    assert.equal(receivedFile, fixture);
    assert.equal(imports, 1);
    assert.equal(input.value, "");
    assert.match(document.body.textContent ?? "", /Monday.*5 sessions/);
    assert.match(document.body.textContent ?? "", /Tuesday.*5 sessions/);
    assert.ok(screen.getByText("Compare with original image"));
    assert.ok(screen.getByText("One attendance mark"));
    const subjectToCorrect = (screen.getAllByLabelText("Subject name") as HTMLInputElement[]).find((field) => field.value === "DIP -A");
    if (subjectToCorrect) {
      fireEvent.change(subjectToCorrect, { target: { value: "DIP-A" } });
      assert.ok((screen.getAllByLabelText("Subject name") as HTMLInputElement[]).some((field) => field.value === "DIP-A"));
    }
    const confirm = screen.getByRole("button", { name: "Confirm timetable" }) as HTMLButtonElement;
    assert.equal(confirm.disabled, true);
    fireEvent.click(screen.getByRole("radio", { name: /One attendance mark/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /I checked the highlighted periods/ }));
    assert.equal(confirm.disabled, false);
    fireEvent.click(confirm);
    await screen.findByText("Just the numbers we need.");
    assert.ok(screen.getByText("How is attendance checked?"));
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    fireEvent.click(screen.getByText("Upload my timetable").closest("label")!);
    assert.equal(nativeClicks, 3);
    fireEvent.change(input, { target: { files: [selectedFile] } });
    await screen.findByText("Is this your week?");
    assert.equal(imports, 2);
    assert.equal(input.value, "");
  } finally { cleanup(); dom.window.close(); }
});

test("a failed replacement keeps the confirmed timetable and offers manual entry", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, within, fireEvent, cleanup } = await import("@testing-library/react");
  const screen = within(dom.window.document.body);
  const { default: CrowApp } = await import("../components/crow-app.tsx");
  let attempts = 0;
  let failImport = () => {};
  try {
    render(<CrowApp importer={async () => {
      attempts += 1;
      if (attempts === 1) return parseTimetableText("Monday 09:00-10:00 Mathematics");
      return new Promise((_, reject) => { failImport = () => reject(new Error("The photo could not be read. Try a clearer PNG.")); });
    }} />);
    const input = screen.getByLabelText("Upload timetable photo or PDF") as HTMLInputElement;
    const file = new dom.window.File(["image"], "monday.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText("Is this your week?");
    fireEvent.click(screen.getByRole("button", { name: "Confirm timetable" }));
    await screen.findByText("Just the numbers we need.");
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    fireEvent.change(input, { target: { files: [file] } });
    assert.ok(screen.getByText("Reading your timetable…"));
    failImport();
    await screen.findByRole("alert");
    assert.match(screen.getByRole("alert").textContent ?? "", /Try a clearer PNG/);
    assert.ok(screen.getByText("Select the timetable area"));
    assert.ok(screen.getByRole("img", { name: "Original timetable image for selecting the weekly grid" }));
    assert.equal(input.value, "");
    fireEvent.click(screen.getByRole("button", { name: "Continue current timetable" }));
    await screen.findByText("Just the numbers we need.");
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    fireEvent.click(screen.getByRole("button", { name: "Enter timetable manually" }));
    assert.ok(screen.getByText(/Build your weekly timetable here/));
  } finally { cleanup(); dom.window.close(); }
});

test("retrying the same file after an import error starts a fresh attempt", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, within, fireEvent, cleanup } = await import("@testing-library/react");
  const screen = within(dom.window.document.body);
  const { default: CrowApp } = await import("../components/crow-app.tsx");
  let attempts = 0;
  try {
    render(<CrowApp importer={async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("Could not read this photo. Try again.");
      return parseTimetableText("Monday 09:00-10:00 Mathematics");
    }} />);
    const input = screen.getByLabelText("Upload timetable photo or PDF") as HTMLInputElement;
    const file = new dom.window.File(["image"], "monday.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByRole("alert");
    assert.equal(input.value, "");
    const retry = screen.getByText("Try another file").closest("label") as HTMLLabelElement;
    assert.equal(retry.htmlFor, input.id);
    fireEvent.click(retry);
    fireEvent.change(input, { target: { files: [file] } });
    await screen.findByText("Is this your week?");
    assert.equal(attempts, 2);
    assert.ok(screen.getByRole("heading", { name: /Monday/ }));
  } finally { cleanup(); dom.window.close(); }
});

test("crop controls remain keyboard-adjustable and retry stays available after failure", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, within, fireEvent, cleanup } = await import("@testing-library/react");
  const screen = within(dom.window.document.body);
  const { default: CropRetry } = await import("../components/crop-retry.tsx");
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "getContext", { configurable: true, value: () => ({ drawImage() {} }) });
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "toDataURL", { configurable: true, value: () => "data:image/png;base64,AA==" });
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "toBlob", { configurable: true, value: (callback: (blob: Blob) => void) => callback(new dom.window.Blob(["crop"], { type: "image/png" })) });
  try {
    render(<CropRetry src="blob:timetable" loading={false} status="" onRetry={async () => { throw new Error("OCR could not read the selected area."); }} />);
    const image = screen.getByRole("img", { name: "Original timetable image for selecting the weekly grid" });
    Object.defineProperties(image, { complete: { value: true }, naturalWidth: { value: 100 }, naturalHeight: { value: 100 } });
    const rightEdge = screen.getByRole("slider", { name: "Right edge" }) as HTMLInputElement;
    fireEvent.change(rightEdge, { target: { value: "80" } });
    assert.equal(rightEdge.value, "80");
    const retry = screen.getByRole("button", { name: "Read selected area" }) as HTMLButtonElement;
    assert.equal(retry.disabled, false);
    fireEvent.click(retry);
    await screen.findByText("OCR could not read the selected area.");
    assert.equal(retry.disabled, false);
    assert.equal(rightEdge.value, "80");
  } finally { cleanup(); dom.window.close(); }
});

test("the forecast previews a missed period or day and Undo keeps the actual record", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000", pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.Element.prototype.scrollIntoView = () => {};
  const { render, within, fireEvent, cleanup } = await import("@testing-library/react");
  const screen = within(dom.window.document.body);
  const { default: Forecast } = await import("../components/forecast.tsx");
  const plan = {
    asOf: "2026-11-29", lastDate: "2026-12-04", rule: "overall" as const, overallTarget: 75,
    overallRecord: { attended: 18, held: 24 },
    subjects: [{ id: "math", name: "Mathematics", code: "MAT", attended: 0, held: 0, target: 75, color: "#ddd" }],
    slots: Array.from({ length: 5 }, (_, day) => ["09:00", "10:00", "11:00"].map((start, index) => ({ id: `${day}-${index}`, weekday: day + 1, subjectId: "math", start, end: `${String(Number(start.slice(0, 2))).padStart(2, "0")}:50` }))).flat(),
    edits: {},
  };
  try {
    render(<Forecast plan={plan} saved={false} onChange={() => {}} onEditTimetable={() => {}} onEditRecord={() => {}} onSave={() => {}} />);
    assert.match(dom.window.document.body.textContent ?? "", /Actual record through.*18\/24/);
    fireEvent.click(screen.getAllByRole("button", { name: "What if I miss this lecture?" })[0]);
    const missed = screen.getByText("If you miss this lecture").closest(".scenario")!;
    assert.match(missed.textContent ?? "", /72\.0%.*18 attended \/ 25 held/);
    assert.match(missed.textContent ?? "", /First recover after 3 more in a row/);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    assert.equal(screen.queryByText("If you miss this lecture"), null);
    assert.match(dom.window.document.body.textContent ?? "", /Actual record through.*18\/24/);
    fireEvent.click(screen.getByRole("button", { name: "What if I miss this day?" }));
    assert.ok(screen.getByText("Sessions in this preview"));
    assert.match(screen.getByText("Sessions in this preview").parentElement?.textContent ?? "", /9:00 am–9:50 am.*10:00 am–10:50 am.*11:00 am–11:50 am/);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    assert.match(dom.window.document.body.textContent ?? "", /Actual record through.*18\/24/);
  } finally { cleanup(); dom.window.close(); }
});

test("past missed sessions use the confirmed multi-period attendance weight", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:3000" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, within, fireEvent, cleanup } = await import("@testing-library/react");
  const screen = within(dom.window.document.body);
  const { default: RecordSetup } = await import("../components/record-setup.tsx");
  let current = {
    asOf: "2026-12-07", lastDate: "2026-12-08", rule: "overall" as const, overallTarget: 75,
    overallRecord: { attended: 0, held: 0 }, sessionCounting: "each" as const,
    subjects: [{ id: "lab", name: "Lab", code: "LAB", attended: 0, held: 0, target: 75, color: "#ddd" }],
    slots: [{ id: "monday-lab", weekday: 1, subjectId: "lab", start: "13:25", end: "15:55", spanPeriods: 3 }], edits: {},
  };
  try {
    render(<RecordSetup plan={current} onChange={(next) => { current = next as typeof current; }} onBack={() => {}} onContinue={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark past classes" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-07" } });
    assert.match(document.body.textContent ?? "", /Selected range:\s*3\/3/);
    fireEvent.click(screen.getByRole("button", { name: "Missed whole day" }));
    assert.match(document.body.textContent ?? "", /Selected range:\s*0\/3/);
    fireEvent.click(screen.getByRole("button", { name: "Use these counts" }));
    assert.deepEqual(current.overallRecord, { attended: 0, held: 3 });
  } finally { cleanup(); dom.window.close(); }
});
