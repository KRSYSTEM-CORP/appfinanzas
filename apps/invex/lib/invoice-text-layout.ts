/** Text positioned on a page, in a top-to-bottom coordinate system. */
export type InvoiceTextCell = { text: string; x: number; y: number; width: number; height: number };

/** Rebuild rows from PDF text spans or OCR words, preserving large column gaps. */
export function invoiceLayoutText(input: InvoiceTextCell[]): string {
  const cells = input.filter(c => c.text.trim() && [c.x, c.y, c.width, c.height].every(Number.isFinite) &&
    c.width >= 0 && c.height > 0).slice(0, 30_000).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: { y: number; height: number; cells: InvoiceTextCell[] }[] = [];
  for (const cell of cells) {
    const last = rows.at(-1);
    if (last && Math.abs(cell.y - last.y) <= Math.max(2, Math.min(cell.height, last.height) * 0.35)) {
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
