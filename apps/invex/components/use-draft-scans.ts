"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { completeReading, newReading, queueLimit, restoreReadings, type Reading } from "@/lib/scan-queue";

// The document header and scan area are separate client islands.
const busy = new Set<string>();
function subscribe(notify: () => void) {
  window.addEventListener("invex:pending", notify);
  return () => window.removeEventListener("invex:pending", notify);
}
function mark(id: string, value: boolean) {
  if (busy.has(id) === value) return;
  if (value) busy.add(id);
  else busy.delete(id);
  window.dispatchEvent(new Event("invex:pending"));
}
export function usePendingScans(id: string) {
  return useSyncExternalStore(subscribe, () => busy.has(id), () => true);
}

export function useDraftScans(id: string, actor: string, locationId: string, savedIds: string[]) {
  const key = `invex:scans:v1:${actor}:${id}`;
  const known = useRef(savedIds);
  const rows = useRef<Reading[]>([]);
  const [queue, setQueue] = useState<Reading[]>([]);
  const [warning, setWarning] = useState("");
  const [ready, setReady] = useState(false);
  const partial = useRef(false);

  const commit = useCallback((next: Reading[]) => {
    rows.current = next;
    mark(id, next.length > 0 || partial.current);
    try {
      if (next.length) sessionStorage.setItem(key, JSON.stringify(next));
      else sessionStorage.removeItem(key);
    } catch {
      setWarning("Sin recuperación local. Mantén abierta esta pantalla hasta resolver las lecturas.");
    }
    setQueue(next);
  }, [id, key]);

  useEffect(() => {
    let restored: Reading[] = [];
    let failed = false;
    try { restored = restoreReadings(sessionStorage.getItem(key)); }
    catch { failed = true; }
    const saved = new Set(known.current);
    const unresolved = restored.filter(row => !saved.has(row.operationId));
    const recovered = restored.length - unresolved.length;
    if (recovered) {
      restored = unresolved;
      try {
        if (restored.length) sessionStorage.setItem(key, JSON.stringify(restored));
        else sessionStorage.removeItem(key);
      } catch { failed = true; }
    }
    rows.current = restored;
    mark(id, restored.length > 0);
    const timer = setTimeout(() => {
      setQueue(rows.current);
      setReady(true);
      if (recovered) setWarning("Verificación completada. El borrador ya contiene la lectura pendiente.");
      if (failed) setWarning("No se pudo recuperar la cola. Comprueba el borrador antes de seguir.");
    }, 0);
    const leave = (event: BeforeUnloadEvent) => {
      if (busy.has(id)) { event.preventDefault(); event.returnValue = true; }
    };
    window.addEventListener("beforeunload", leave);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", leave);
      mark(id, false);
    };
  }, [key, id]);

  const inputChanged = useCallback((hasText: boolean) => {
    partial.current = hasText;
    mark(id, rows.current.length > 0 || hasText);
  }, [id]);

  function enqueue(code: string, source: Reading["source"]) {
    if (!code.trim() || code.trim().length > 128 || rows.current.length >= queueLimit) {
      setWarning(rows.current.length >= queueLimit
        ? "Cola llena. Revisa las lecturas y vuelve a escanear este artículo."
        : "Código no válido. Debe tener entre 1 y 128 caracteres.");
      return false;
    }
    commit([...rows.current, newReading(code, source, locationId)]);
    return true;
  }
  function update(operationId: string, changes: Partial<Omit<Reading,"operationId"|"code"|"source">>) {
    const [first, ...rest] = rows.current;
    if (first?.operationId === operationId) commit([{ ...first, ...changes }, ...rest]);
  }
  function complete(operationId: string) {
    commit(completeReading(rows.current, operationId));
  }
  return { ready, queue, warning, enqueue, update, complete, inputChanged };
}
