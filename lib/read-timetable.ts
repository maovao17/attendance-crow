import { extractGridTimetable, type Crop } from "./grid-timetable.ts";
import { mergeTimetables, parseTimetableText, type ImportedTimetable } from "./timetable-import.ts";
import { PSM } from "tesseract.js";

let ocrWorker: Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>> | null = null;
class OcrStartupError extends Error {}

async function worker() {
  if (!ocrWorker) {
    const { createWorker } = await import("tesseract.js");
    let stage = "loading the OCR worker";
    try {
      ocrWorker = await createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr",
        logger: (progress) => { stage = progress.status; },
        errorHandler: (error) => { console.error("Timetable OCR worker error:", error); },
      });
    } catch (cause) {
      console.error(`Timetable OCR failed while ${stage}:`, cause);
      throw new OcrStartupError(`Text recognition could not start while ${stage}. Reload and retry; if it still fails, enter periods manually.`, { cause });
    }
  }
  return ocrWorker;
}

async function photoCanvas(file: File): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("This photo format could not be opened in the browser. Try a PNG or JPEG image."); }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const drawing = canvas.getContext("2d");
  if (drawing) {
    drawing.fillStyle = "#ffffff";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(bitmap, 0, 0);
  }
  bitmap.close();
  return canvas;
}

async function gridFromCanvas(canvas: HTMLCanvasElement): Promise<ImportedTimetable | null> {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const raster = { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data, channels: 4 as const };
  const engine = await worker();
  await engine.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  return extractGridTimetable(raster, async ({ left, top, width, height }: Crop) => {
    const crop = document.createElement("canvas");
    crop.width = width * 5;
    crop.height = height * 5;
    const drawing = crop.getContext("2d");
    if (!drawing) return { text: "", confidence: 0 };
    drawing.imageSmoothingEnabled = true;
    drawing.drawImage(canvas, left, top, width, height, 0, 0, crop.width, crop.height);
    const result = await engine.recognize(crop);
    return { text: result.data.text.trim(), confidence: result.data.confidence };
  });
}

async function textFromCanvas(canvas: HTMLCanvasElement): Promise<string> {
  const engine = await worker();
  await engine.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  return (await engine.recognize(canvas)).data.text;
}

async function readPdf(file: File): Promise<ImportedTimetable[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  let task: ReturnType<typeof pdfjs.getDocument>;
  try { task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }); }
  catch { throw new Error("This PDF could not be opened. Try an unlocked PDF or upload a photo of the timetable."); }
  let pdf: Awaited<typeof task.promise>;
  try { pdf = await task.promise; }
  catch { throw new Error("This PDF could not be opened. Try an unlocked PDF or upload a photo of the timetable."); }
  const parts: ImportedTimetable[] = [];
  try {
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const content = await page.getTextContent();
      const items = content.items.filter((item): item is typeof item & { str: string; transform: number[] } => "str" in item && "transform" in item);
      const lines = new Map<number, { x: number; str: string }[]>();
      for (const item of items) {
        const y = Math.round(item.transform[5] / 4) * 4;
        const line = lines.get(y) ?? [];
        line.push({ x: item.transform[4], str: item.str });
        lines.set(y, line);
      }
      const text = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, line]) => line.sort((a, b) => a.x - b.x).map((item) => item.str).join(" ")).join("\n");
      let best = parseTimetableText(text);
      {
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (context) {
          await page.render({ canvasContext: context, canvas, viewport }).promise;
          try {
            const grid = await gridFromCanvas(canvas);
            if (grid && grid.slots.length > best.slots.length) best = grid;
            if (!grid && best.slots.length === 0) {
              const ocr = parseTimetableText(await textFromCanvas(canvas));
              if (ocr.slots.length > best.slots.length) best = ocr;
            }
          } catch {
            if (!best.slots.length) throw new Error("The PDF page opened, but OCR could not read its image. Export the timetable page as a clear PNG or enter periods manually.");
            best.notes.push("Some PDF cells could not be checked by OCR; compare these periods with the original page.");
          }
        }
      }
      if (best.slots.length) parts.push(best);
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return parts;
}

type PhotoReading = { grid: ImportedTimetable | null; text: ImportedTimetable };
type Readers = { photo?: (file: File) => Promise<PhotoReading>; pdf?: (file: File) => Promise<ImportedTimetable[]> };

async function readPhoto(file: File): Promise<PhotoReading> {
  const canvas = await photoCanvas(file);
  try {
    const grid = await gridFromCanvas(canvas);
    const text = parseTimetableText(await textFromCanvas(canvas));
    return { grid, text };
  } catch (cause) {
    if (cause instanceof OcrStartupError) throw cause;
    console.error("Timetable OCR failed after startup:", cause);
    throw new Error("Text recognition started, but could not finish reading this photo. Try a clearer PNG or JPEG, or enter periods manually.", { cause });
  }
}

export async function importTimetable(file: File, readers: Readers = {}): Promise<ImportedTimetable> {
  if (file.size > 15 * 1024 * 1024) throw new Error("This file is over 15 MB. Export only the timetable page or use a smaller photo.");
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  const isImage = file.type.startsWith("image/");
  if (!isPdf && !isImage) throw new Error("Choose a photo or PDF timetable.");
  if (isPdf) {
    const parts = await (readers.pdf ?? readPdf)(file);
    if (!parts.length) throw new Error("The PDF opened, but no weekday, time, and subject cells were readable. Export the timetable page at higher resolution or enter periods manually.");
    return mergeTimetables(parts);
  }
  const { grid, text } = await (readers.photo ?? readPhoto)(file);
  const best = grid && grid.slots.length >= text.slots.length ? grid : text;
  if (!best.slots.length) throw new Error("The photo opened, but we could not find weekday names and time ranges together. Include both in the selected area, or enter periods manually.");
  return best;
}
