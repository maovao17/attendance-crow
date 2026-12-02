"use client";

import { useRef, useState } from "react";
import { pointOnImage, selectionToPixels, type Selection } from "@/lib/crop-selection";

type Point = { x: number; y: number };

export default function CropRetry({ src, onRetry, loading, status }: { src: string; onRetry: (file: File) => void; loading: boolean; status: string }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const anchor = useRef<Point | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  function point(event: React.PointerEvent): Point {
    const bounds = imageRef.current!.getBoundingClientRect();
    return pointOnImage(event.clientX, event.clientY, bounds);
  }
  function move(event: React.PointerEvent) {
    if (!anchor.current) return;
    const current = point(event);
    setSelection({ left: Math.min(anchor.current.x, current.x), top: Math.min(anchor.current.y, current.y), right: Math.max(anchor.current.x, current.x), bottom: Math.max(anchor.current.y, current.y) });
  }
  function croppedCanvas(box: Selection) {
    const image = imageRef.current;
    if (!image || !image.complete || !image.naturalWidth) return null;
    const { left, top, width, height } = selectionToPixels(box, image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    canvas.getContext("2d")?.drawImage(image, left, top, width, height, 0, 0, width, height);
    return canvas;
  }
  async function retry() {
    if (!selection) return;
    const canvas = croppedCanvas(selection);
    if (!canvas) return;
    setPreview(canvas.toDataURL("image/png"));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) onRetry(new File([blob], "selected-timetable-area.png", { type: "image/png" }));
  }

  const ready = selection && selection.right - selection.left > 0.08 && selection.bottom - selection.top > 0.08;
  return <section className="mt-6 w-full rounded-xl border border-[#dedfd9] bg-white p-4 text-left sm:p-5">
    <h2 className="text-sm font-semibold">Select the timetable area</h2>
    <p className="mt-1 text-xs leading-5 text-[#697378]">Drag across the weekly grid, including its weekday names and times. Adjust the box by drawing it again. Your original image stays here.</p>
    <div className="mt-3 rounded border border-[#e4e5e1]">
      <div className="relative w-full select-none">
        <img ref={imageRef} src={src} alt="Original timetable image for selecting the weekly grid" className="block h-auto w-full" draggable={false} />
        <div className="absolute inset-0 cursor-crosshair touch-none" onPointerDown={(event) => { anchor.current = point(event); setSelection(null); setPreview(null); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={move} onPointerUp={(event) => { move(event); anchor.current = null; }} onPointerCancel={() => { anchor.current = null; }} />
        {selection && <div className="pointer-events-none absolute border-2 border-[#315cd0] bg-[#315cd0]/15" style={{ left: `${selection.left * 100}%`, top: `${selection.top * 100}%`, width: `${(selection.right - selection.left) * 100}%`, height: `${(selection.bottom - selection.top) * 100}%` }} />}
      </div>
    </div>
    {preview && <div className="mt-3"><p className="mb-1 text-xs font-semibold">Selected crop</p><img src={preview} alt="Selected timetable crop being read" className="max-h-52 w-full rounded border border-[#e4e5e1] object-contain" /></div>}
    <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" className="primary-button" disabled={!ready || loading} onClick={retry}>Read selected area</button><p role="status" aria-live="polite" className="text-xs leading-5 text-[#59656b]">{loading ? "Reading selected area…" : status}</p></div>
  </section>;
}
