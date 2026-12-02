export type Selection = { left: number; top: number; right: number; bottom: number };
export type ImageBounds = { left: number; top: number; width: number; height: number };

export function pointOnImage(clientX: number, clientY: number, bounds: ImageBounds) {
  return {
    x: Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height)),
  };
}

export function selectionToPixels(selection: Selection, naturalWidth: number, naturalHeight: number) {
  const left = Math.max(0, Math.floor(selection.left * naturalWidth));
  const top = Math.max(0, Math.floor(selection.top * naturalHeight));
  const right = Math.min(naturalWidth, Math.ceil(selection.right * naturalWidth));
  const bottom = Math.min(naturalHeight, Math.ceil(selection.bottom * naturalHeight));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
