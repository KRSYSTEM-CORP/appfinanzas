export type SignaturePoint = [number, number];
export type DispatchSignature = SignaturePoint[][];

/** Integer coordinates in a fixed 1000 × 1000 space, with bounded payloads. */
export function validateDispatchSignature(value: unknown): DispatchSignature | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) return null;
  let count = 0;
  let moved = false;
  for (const stroke of value) {
    if (!Array.isArray(stroke) || stroke.length < 2) return null;
    let previous: SignaturePoint | null = null;
    for (const point of stroke) {
      if (++count > 1600 || !Array.isArray(point) || point.length !== 2 ||
        !point.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 1000)) return null;
      const current = point as SignaturePoint;
      if (previous && Math.abs(current[0] - previous[0]) + Math.abs(current[1] - previous[1]) >= 3) moved = true;
      previous = current;
    }
  }
  return moved ? value as DispatchSignature : null;
}

export function dispatchNumberLabel(number: number): string {
  return `Salida #${number}`;
}
