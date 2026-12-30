"use client";

import { usePendingScans } from "@/components/use-draft-scans";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardCheck, LoaderCircle } from "lucide-react";
import { confirmManualReceipt, confirmReceipt } from "@/lib/warehouse-actions";

export function ConfirmMovement({ kind, id }: { kind: "entrada" | "entrada sin orden"; id: string }) {
  const scansPending = usePendingScans(id);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  function confirm() {
    if (scansPending || pending || done) return;
    setError("");
    startTransition(async () => {
      try {
        const result = kind === "entrada" ? await confirmReceipt(id) : await confirmManualReceipt(id);
        if (!result.ok) { setError(result.error); return; }
        setDone(true);
        dialog.current?.close();
        router.refresh();
      } catch {
        setError("No se pudo confirmar el movimiento. Revisa la conexión e intenta otra vez.");
      }
    });
  }
  return <>
    <button type="button" disabled={pending || done || scansPending} title={scansPending ? "Resuelve las lecturas pendientes" : undefined} onClick={() => { setError(""); dialog.current?.showModal(); }}
      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-60">
      <Check size={16} />{scansPending ? "Lecturas pendientes" : `Confirmar ${kind}`}
    </button>
    {done && <span role="status" className="invex-confirmed ml-2 inline-flex rounded-xl bg-green/10 px-3 py-2 text-xs font-semibold text-green">Confirmada</span>}
    <dialog ref={dialog} className="invex-dialog" aria-labelledby={titleId} onCancel={(event) => { if (pending) event.preventDefault(); }} onClick={(event) => { if (event.target === event.currentTarget && !pending) dialog.current?.close(); }}>
      <div className="invex-dialog-inner">
        <span className="mb-3 grid size-10 place-items-center rounded-xl bg-brand/10 text-brand"><ClipboardCheck size={20} /></span>
        <h2 id={titleId} className="text-xl font-semibold tracking-tight">{scansPending ? "Lecturas pendientes" : `Confirmar ${kind}`}</h2>
        <p className="mt-2 text-sm text-ink-muted">Se actualizarán las existencias del almacén.</p>
        {error && <p role="alert" className="mt-3 text-xs text-red">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={() => dialog.current?.close()} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold">Cancelar</button>
          <button type="button" disabled={pending} onClick={confirm} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white">
            {pending ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{pending ? "Confirmando…" : "Confirmar"}
          </button>
        </div>
      </div>
    </dialog>
  </>;
}
