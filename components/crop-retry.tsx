"use client";

import { useRef, useState } from "react";
import { pointOnImage, selectionToPixels, type Selection } from "@/lib/crop-selection";

type Point = { x: number; y: number };

export default function CropRetry({ src, onRetry, loading, status }: { src: string; onRetry: (file: File) => void | Promise<void>; loading: boolean; status: string }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const anchor = useRef<Point | null>(null);
  const [selection, setSelection] = useState<Selection>({ left: 0, top: 0, right: 1, bottom: 1 });
  const [preview, setPreview] = useState<string | null>(null);
  const [cropError, setCropError] = useState("");

  function point(event: React.PointerEvent): Point {
    const bounds = imageRef.current!.getBoundingClientRect();
    return pointOnImage(event.clientX, event.clientY, bounds);
  }
  function move(event: React.PointerEvent) {
    if (!anchor.current) return;
    const current = point(event);
    let left = Math.min(anchor.current.x, current.x), right = Math.max(anchor.current.x, current.x);
    let top = Math.min(anchor.current.y, current.y), bottom = Math.max(anchor.current.y, current.y);
    if (right - left < 0.08) {
      if (left + 0.08 <= 1) right = left + 0.08;
      else left = right - 0.08;
    }
    if (bottom - top < 0.08) {
      if (top + 0.08 <= 1) bottom = top + 0.08;
      else top = bottom - 0.08;
    }
    setSelection({ left, top, right, bottom });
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
    setCropError("");
    try {
      const canvas = croppedCanvas(selection);
      if (!canvas) throw new Error("Wait for the image to finish loading, then try again.");
      setPreview(canvas.toDataURL("image/png"));
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("The selected area could not be prepared. Adjust the crop and try again.");
      await onRetry(new File([blob], "selected-timetable-area.png", { type: "image/png" }));
    } catch (cause) {
      setCropError(cause instanceof Error ? cause.message : "The selected area could not be prepared. Adjust the crop and try again.");
    }
  }

  function adjustEdge(edge: keyof Selection, value: number) {
    setPreview(null);
    setSelection((current) => {
      const position = value / 100;
      const next = { ...current };
      if (edge === "left") next.left = Math.min(position, next.right - 0.08);
      else if (edge === "right") next.right = Math.max(position, next.left + 0.08);
      else if (edge === "top") next.top = Math.min(position, next.bottom - 0.08);
      else next.bottom = Math.max(position, next.top + 0.08);
      return next;
    });
  }

  const ready = selection.right - selection.left >= 0.08 && selection.bottom - selection.top >= 0.08;
  const cropControls: { edge: keyof Selection; label: string; min: number; max: number }[] = [
    { edge: "left", label: "Left edge", min: 0, max: selection.right * 100 - 8 },
    { edge: "top", label: "Top edge", min: 0, max: selection.bottom * 100 - 8 },
    { edge: "right", label: "Right edge", min: selection.left * 100 + 8, max: 100 },
    { edge: "bottom", label: "Bottom edge", min: selection.top * 100 + 8, max: 100 },
  ];
  return <section className="mt-6 w-full rounded-xl border border-[#dedfd9] bg-white p-4 text-left sm:p-5">
    <h2 className="text-sm font-semibold">Select the timetable area</h2>
    <p className="mt-1 text-xs leading-5 text-[#697378]">Drag across the weekly grid, including its weekday names and times. You can also adjust the crop with the keyboard controls below. Your original image stays here.</p>
    <div className="mt-3 rounded border border-[#e4e5e1]">
      <div className="relative w-full select-none">
        <img ref={imageRef} src={src} alt="Original timetable image for selecting the weekly grid" className="block h-auto w-full" draggable={false} />
        <div className="absolute inset-0 cursor-crosshair touch-none" onPointerDown={(event) => { anchor.current = point(event); setPreview(null); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={move} onPointerUp={(event) => { move(event); anchor.current = null; }} onPointerCancel={() => { anchor.current = null; }} />
        <div className="pointer-events-none absolute border-2 border-[#315cd0] bg-[#315cd0]/15" style={{ left: `${selection.left * 100}%`, top: `${selection.top * 100}%`, width: `${(selection.right - selection.left) * 100}%`, height: `${(selection.bottom - selection.top) * 100}%` }} />
      </div>
    </div>
    <fieldset className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <legend className="mb-2 text-xs font-semibold">Adjust crop with keyboard</legend>
      {cropControls.map(({ edge, label, min, max }) => <label key={edge} className="block text-xs text-[#59656b]">
        <span className="flex justify-between"><span>{label}</span><span>{Math.round(selection[edge] * 100)}%</span></span>
        <input aria-label={label} className="mt-1 w-full accent-[#315cd0]" type="range" min={min} max={max} step="1" value={selection[edge] * 100} onChange={(event) => adjustEdge(edge, Number(event.target.value))} />
      </label>)}
    </fieldset>
    {preview && <div className="mt-3"><p className="mb-1 text-xs font-semibold">Selected crop</p><img src={preview} alt="Selected timetable crop being read" className="max-h-52 w-full rounded border border-[#e4e5e1] object-contain" /></div>}
    <div className="mt-4 flex flex-wrap items-center gap-3"><button type="button" className="primary-button" disabled={!ready || loading} onClick={retry}>Read selected area</button><p role="status" aria-live="polite" className="text-xs leading-5 text-[#59656b]">{loading ? "Reading selected area…" : cropError || status}</p></div>
  </section>;
}
