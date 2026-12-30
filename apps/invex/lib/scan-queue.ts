export type Reading = {
  operationId: string;
  code: string;
  source: "SCANNER" | "CAMERA";
  packageCount: string;
  batchNumber: string;
  expirationDate: string;
  locationId: string;
  // The response might have been lost after commit. Freeze the payload until resolved.
  uncertain: boolean;
};

export const queueLimit = 200;

export function newReading(code: string, source: Reading["source"], locationId: string): Reading {
  return {
    operationId: crypto.randomUUID(), code: code.trim(), source, locationId,
    packageCount: "1", batchNumber: "", expirationDate: "", uncertain: false,
  };
}

export function restoreReadings(raw: string | null): Reading[] {
  if (!raw) return [];
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.length > queueLimit ||
    !rows.every(row => row && typeof row === "object" &&
      typeof row.operationId === "string" && /^[0-9a-f-]{36}$/i.test(row.operationId) &&
      typeof row.code === "string" && row.code.length > 0 && row.code.length <= 128 &&
      (row.source === "SCANNER" || row.source === "CAMERA") &&
      typeof row.uncertain === "boolean" && typeof row.packageCount === "string" &&
      typeof row.batchNumber === "string" && typeof row.expirationDate === "string" &&
      typeof row.locationId === "string") || new Set(rows.map(row => row.operationId)).size !== rows.length) {
    throw new Error("Lecturas no válidas");
  }
  return rows;
}

// Each physical trigger has its own id. Consecutive equal barcodes are legitimate.
export function completeReading(queue: Reading[], operationId: string) {
  return queue[0]?.operationId === operationId ? queue.slice(1) : queue;
}

// Ignore isolated decodes and alternating labels. A repeated presentation in
// this camera session requires explicit confirmation, even after another label.
export function cameraGate() {
  const accepted = new Set<string>();
  let candidate = "";
  let shown = "";
  return (value: string) => {
    if (!value || value !== candidate) { candidate = value; return "wait"; }
    if (shown === value) return "wait";
    shown = value;
    if (accepted.has(value)) return "repeat";
    accepted.add(value);
    return "accept";
  };
}
