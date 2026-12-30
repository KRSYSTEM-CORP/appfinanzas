"use client";

import Link from "next/link";
import { ScanReview } from "@/components/scan-review";

type LocationOption = { id: string; name: string; code: string };

export function DispatchScanPanel({ actor, savedIds, dispatchId, locations, startWithCamera = false }: {
  actor: string; savedIds: string[]; dispatchId: string; locations: LocationOption[]; startWithCamera?: boolean;
}) {
  return <ScanReview key={dispatchId} id={dispatchId} actor={actor} savedIds={savedIds} mode="dispatch" locations={locations} startWithCamera={startWithCamera}
    unknown={(unknownCode, close) => (
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="unknown-dispatch-barcode-title"><div className="invex-scan-dialog max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5"><p className="text-[10px] font-medium text-amber">Producto sin código de barra</p><h2 id="unknown-dispatch-barcode-title" className="mt-1 text-lg font-semibold">No se puede registrar la salida todavía</h2><p className="mt-1.5 text-xs leading-5 text-ink-muted">Un gerente debe asociar un código al producto antes de retirarlo del almacén.</p><p className="mt-3 break-all rounded-lg bg-surface-soft px-3 py-2 font-mono text-[11px]">{unknownCode}</p><div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={close} className="min-h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Descartar lectura</button><Link href={`/codigos?codigo=${encodeURIComponent(unknownCode)}&returnTo=${encodeURIComponent(`/salidas/${dispatchId}`)}`} className="inline-flex min-h-10 items-center rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep">Abrir códigos</Link></div></div></div>
    )} />;
}
