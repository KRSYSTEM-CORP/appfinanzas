"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ScanLine } from "lucide-react";
import { createDispatch } from "@/lib/warehouse-actions";

type Warehouse = { id: string; name: string };
type Draft = { id: string; warehouseId: string; sequenceNumber: number };

export function MobileDispatchPicker({ warehouses, drafts, preferredId }: {
  warehouses: Warehouse[]; drafts: Draft[]; preferredId?: string;
}) {
  const router = useRouter();
  const preferred = drafts.find((draft) => draft.id === preferredId);
  const [warehouseId, setWarehouseId] = useState(preferred?.warehouseId ?? (warehouses.length === 1 ? warehouses[0].id : ""));
  const [draftId, setDraftId] = useState(preferred?.id ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const operation = useRef<string | null>(null);
  const available = drafts.filter((draft) => draft.warehouseId === warehouseId);

  function openCamera() {
    if (!warehouseId || pending) return;
    setError("");
    startTransition(async () => {
      try {
        let id = draftId;
        if (!id) {
          const result = await createDispatch({ warehouseId, operationId: operation.current ??= crypto.randomUUID() });
          if (!result.ok) { setError(result.error); return; }
          if (!result.id) { setError("Revisa el historial de salidas antes de repetir."); return; }
          id = result.id;
        }
        router.push(`/salidas/${encodeURIComponent(id)}?escanear=1&intento=${Date.now()}`);
      } catch {
        setError("No recibimos la confirmación. Revisa el historial o intenta nuevamente.");
      }
    });
  }

  return <section className="mt-5 rounded-[22px] border border-brand/30 bg-surface p-4 sm:p-5">
    <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><ScanLine className="size-4" /></span>
      <div><h2 className="text-sm font-semibold">Escanear una salida</h2><p className="mt-0.5 text-xs text-ink-muted">Crea una salida o retoma un borrador. Al continuar se abrirá el escáner.</p></div>
    </div>
    {!warehouses.length ? <p className="mt-3 text-xs text-red">No hay un almacén activo en esta sucursal.</p> : <>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold">Almacén
          <select value={warehouseId} disabled={pending} onChange={(event) => { setWarehouseId(event.target.value); setDraftId(""); operation.current = null; }} className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm">
            <option value="">Selecciona un almacén</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Salida
          <select value={draftId} disabled={!warehouseId || pending} onChange={(event) => { setDraftId(event.target.value); operation.current = null; }} className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm">
            <option value="">Nueva salida</option>{available.map((draft) => <option key={draft.id} value={draft.id}>Salida #{draft.sequenceNumber}</option>)}
          </select>
        </label>
      </div>
      <button type="button" onClick={openCamera} disabled={!warehouseId || pending} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white disabled:opacity-50"><ScanLine className="size-4" />{pending ? "Abriendo…" : draftId ? "Abrir escáner" : "Crear salida y escanear"}</button>
    </>}
    {error && <p role="alert" className="mt-3 text-xs text-red">{error}</p>}
  </section>;
}
