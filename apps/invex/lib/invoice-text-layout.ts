/** Text positioned on a page, in a top-to-bottom coordinate system. */
export type InvoiceTextCell = { text: string; x: number; y: number; width: number; height: number };

export type InvoiceTextBaseline = { x0: number; y0: number; x1: number; y1: number };

/** Median OCR baseline slope (dy / dx), in image coordinates, where y increases downward. */
export function estimateInvoiceSkew(baselines: InvoiceTextBaseline[]): number {
  const slopes = baselines.filter(b => [b.x0, b.y0, b.x1, b.y1].every(Number.isFinite) &&
    Math.abs(b.x1 - b.x0) >= 100).map(b => (b.y1 - b.y0) / (b.x1 - b.x0))
    .filter(s => Math.abs(s) <= 0.15).sort((a, b) => a - b);
  return slopes.length >= 3 ? slopes[Math.floor(slopes.length / 2)] : 0;
}

/** Rebuild rows from PDF text spans or OCR words, preserving large column gaps. */
export function invoiceLayoutText(input: InvoiceTextCell[], skew = 0): string {
  const slope = Number.isFinite(skew) && Math.abs(skew) <= 0.15 ? skew : 0;
  const cells = input.filter(c => c.text.trim() && [c.x, c.y, c.width, c.height].every(Number.isFinite) &&
    c.width >= 0 && c.height > 0).slice(0, 30_000).map(c => ({ ...c, y: c.y - slope * c.x }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: { y: number; height: number; cells: InvoiceTextCell[] }[] = [];
  for (const cell of cells) {
    const last = rows.at(-1);
    // OCR word boxes have different bottoms for descenders and punctuation.
    // Compare their vertical centres rather than requiring a common bottom.
    const centre = cell.y - cell.height / 2;
    const lastCentre = last ? last.y - last.height / 2 : 0;
    if (last && Math.abs(centre - lastCentre) <= Math.max(2, Math.min(cell.height, last.height) * 0.55)) {
      last.cells.push(cell);
    } else rows.push({ y: cell.y, height: cell.height, cells: [cell] });
  }
  return rows.map(row => {
    row.cells.sort((a, b) => a.x - b.x);
    let result = "", right = 0;
    for (const cell of row.cells) {
      const gap = cell.x - right;
      if (result) result += gap > Math.max(8, row.height * 1.3) ? " | " : " ";
      result += cell.text.trim();
      right = cell.x + cell.width;
    }
    return result;
  }).join("\n");
}
