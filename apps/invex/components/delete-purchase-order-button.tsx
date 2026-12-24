"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deletePurchaseOrder } from "@/lib/purchase-order-actions";

export function DeletePurchaseOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function remove() {
    setError("");
    startTransition(async () => {
      try {
        const result = await deletePurchaseOrder(orderId);
        if (!result.ok) { setError(result.error); return; }
        setConfirming(false);
        router.push("/ordenes?vista=canceladas");
        router.refresh();
      } catch {
        setError("No se pudo completar la solicitud. Revisa el estado de la orden.");
      }
    });
  }

  return <div className="text-xs">
    {!confirming ? <button type="button" onClick={() => setConfirming(true)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-red/30 px-4 font-semibold text-red hover:bg-red/10">
      <Trash2 className="size-4" />Eliminar orden
    </button> : <div className="max-w-sm rounded-xl border border-red/30 bg-surface p-3">
      <p className="font-semibold">¿Eliminar esta orden?</p>
      <p className="mt-1 text-ink-muted">Se retirará de las órdenes activas. Se conservará en el historial y se cancelarán sus recepciones pendientes.</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={remove} disabled={pending} className="rounded-lg bg-red px-3 py-2 font-semibold text-white disabled:opacity-60">{pending ? "Eliminando…" : "Confirmar eliminación"}</button>
        <button type="button" onClick={() => { setConfirming(false); setError(""); }} disabled={pending} className="rounded-lg border border-line px-3 py-2">Volver</button>
      </div>
    </div>}
    {error && <p role="alert" className="mt-2 text-red">{error}</p>}
  </div>;
}
