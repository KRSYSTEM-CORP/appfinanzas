"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { createManualReceipt } from "@/lib/warehouse-actions";

export function CreateManualReceiptForm({ warehouses, initialCode, productName }: {
  warehouses: { id: string; name: string }[]; initialCode: string; productName: string;
}) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [kind, setKind] = useState<"INITIAL" | "OTHER">("INITIAL");
  const [reason, setReason] = useState("");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      try {
        const result = await createManualReceipt({ operationId: operation.current ??= crypto.randomUUID(), kind, reason, warehouseId: warehouseId || undefined });
        if (!result.ok) { setError(result.error); return; }
        if (!result.id) { setError("La entrada se guardó, pero no se pudo abrir."); return; }
        const query = initialCode ? `?codigo=${encodeURIComponent(initialCode)}` : "";
        router.push(`/entradas-sin-orden/${result.id}${query}`);
        router.refresh();
      } catch { setError("No se pudo preparar la entrada. Intenta de nuevo."); }
    });
  }
  const field = "mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand";
  return <form onSubmit={submit} className="space-y-4 rounded-[22px] border border-line bg-surface p-4 sm:p-5">
    <h2 className="text-base font-semibold">Nueva entrada sin orden</h2>
    {initialCode && <p className="rounded-xl bg-brand/5 px-3 py-2 text-xs text-brand">{productName} · {initialCode}</p>}
    <label className="block text-xs font-medium">Tipo de entrada
      <select value={kind} onChange={(event) => { setKind(event.target.value as "INITIAL" | "OTHER"); operation.current = null; }} className={field}>
        <option value="INITIAL">Inventario inicial</option><option value="OTHER">Otra entrada sin orden</option>
      </select>
    </label>
    <p className="text-xs text-ink-muted">{kind === "INITIAL" ? "Solo para productos sin existencias ni movimientos anteriores." : "Para ingresos sin orden de compra. El motivo quedará en el historial."}</p>
    <label className="block text-xs font-medium">Motivo
      <textarea required minLength={5} maxLength={500} value={reason} onChange={(event) => { setReason(event.target.value); operation.current = null; }} placeholder="Describe por qué se registra esta entrada" className="mt-1.5 min-h-24 w-full rounded-xl border border-line bg-surface p-3 text-sm outline-none focus:border-brand" />
    </label>
    {warehouses.length > 0 && <label className="block text-xs font-medium">Almacén
      <select value={warehouseId} onChange={(event) => { setWarehouseId(event.target.value); operation.current = null; }} className={field}>
        {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
      </select>
    </label>}
    {error && <p role="alert" className="text-xs text-red">{error}</p>}
    <button disabled={pending || reason.trim().length < 5} className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60">
      {pending ? <LoaderCircle size={16} className="animate-spin" /> : <ArrowRight size={16} />} {pending ? "Preparando…" : "Continuar al escaneo"}
    </button>
  </form>;
}
