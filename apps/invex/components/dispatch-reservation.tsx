"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock3, RotateCw } from "lucide-react";
import { changeDispatchReservation } from "@/lib/warehouse-actions";
import { ConfirmDispatchButton } from "@/components/confirm-dispatch-button";

type Props = {
  dispatchId: string; version: string; remainingMs: number; until: string | null; minutes: number; invalidLot: boolean;
};

export function DispatchReservation({ dispatchId, version, remainingMs, until, minutes, invalidLot }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(remainingMs <= 0);
  const [ask, setAsk] = useState<"release" | "reserve" | null>(null);
  useEffect(() => {
    if (remainingMs <= 0) return;
    const timer = setTimeout(() => { setExpired(true); router.refresh(); }, remainingMs);
    return () => clearTimeout(timer);
  }, [remainingMs, router]);

  function apply(action: "release" | "reserve") {
    setError("");
    start(async () => {
      try {
        const result = await changeDispatchReservation(dispatchId, version, action);
        if (!result.ok) { setError(result.error); return; }
        setAsk(null);
        router.refresh();
      } catch {
        setError("No llegó la respuesta. Actualiza la salida antes de volver a intentarlo.");
      }
    });
  }
  const active = until && !expired && !invalidLot;
  const button = "min-h-12 rounded-xl border border-line px-4 text-sm font-semibold hover:bg-surface-soft disabled:opacity-50";
  return <section className="mt-4 rounded-[22px] border border-line bg-surface p-4 sm:p-5" aria-label="Reserva del borrador">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className={`flex items-center gap-2 text-base font-semibold ${active ? "text-green" : "text-amber"}`}>
          <Clock3 size={18} className="shrink-0" />
          {active ? `Reserva activa hasta ${until}` : !until ? "Sin reserva" : expired ? "Reserva vencida" : "Revisa el vencimiento de los lotes"}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{active
          ? "Hora de Caracas. Comprueba los lotes y las cantidades antes de firmar."
          : `Reserva las líneas por ${minutes} minutos para preparar la salida. Se asignarán los lotes vigentes que vencen primero.`}</p>
      </div>
      {active && !ask && !pending && <ConfirmDispatchButton dispatchId={dispatchId} version={version} />}
    </div>
    {ask ? <div className="mt-3 rounded-xl bg-surface-soft p-3">
      <p className="text-sm font-medium">{ask === "release"
        ? "Otros borradores podrán usar las unidades. Esta salida conservará sus líneas."
        : `Se volverán a elegir los lotes disponibles por ${minutes} minutos. Revisa el nuevo desglose antes de retirar productos.`}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button disabled={pending} type="button" className={button} onClick={() => { setAsk(null); setError(""); }}>Cancelar</button>
        <button disabled={pending} type="button" className="min-h-12 rounded-xl bg-brand px-4 text-sm font-semibold text-white" onClick={() => apply(ask)}>
          {pending ? "Actualizando…" : ask === "release" ? "Sí, liberar" : "Reasignar lotes"}
        </button>
      </div>
    </div> : <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={button} disabled={pending} onClick={() => until && !expired ? setAsk("reserve") : apply("reserve")}>
        {pending ? "Reservando…" : active ? "Renovar y revisar lotes" : "Reservar productos"}
      </button>
      {until && !expired && <button type="button" className={button} disabled={pending} onClick={() => setAsk("release")}>Liberar reserva</button>}
    </div>}
    {error && <div role="alert" className="mt-3 text-sm text-red">{error}
      <button type="button" className="ml-2 inline-flex items-center gap-1 font-semibold underline" onClick={() => router.refresh()}><RotateCw size={14}/>Actualizar</button>
    </div>}
  </section>;
}
