type PdfImageOperators = {
  save: number; restore: number; transform: number;
  paintImageXObject: number; paintInlineImageXObject: number;
  paintImageXObjectRepeat: number; paintInlineImageXObjectGroup: number;
};

/** A small logo must not turn every searchable PDF page into an OCR page. */
export function hasLargeInvoiceImage(fn: number[], args: unknown[], ops: PdfImageOperators, pageArea: number): boolean {
  if (!Number.isFinite(pageArea) || pageArea <= 0) return false;
  let areaScale = 1;
  const stack: number[] = [];
  const imageOps = new Set([ops.paintImageXObject, ops.paintInlineImageXObject,
    ops.paintImageXObjectRepeat, ops.paintInlineImageXObjectGroup]);
  for (let i = 0; i < fn.length; i++) {
    const op = fn[i];
    if (op === ops.save) stack.push(areaScale);
    else if (op === ops.restore) areaScale = stack.pop() ?? 1;
    else if (op === ops.transform) {
      const a = args[i];
      if (Array.isArray(a) && a.length >= 4 && a.slice(0, 4).every(Number.isFinite))
        areaScale *= Math.abs(a[0] * a[3] - a[1] * a[2]);
    } else if (imageOps.has(op) && areaScale >= pageArea * 0.12) return true;
  }
  return false;
}
