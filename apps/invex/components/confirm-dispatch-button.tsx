"use client";

import { usePendingScans } from "@/components/use-draft-scans";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle } from "lucide-react";
import { DispatchSignaturePad } from "@/components/dispatch-signature-pad";
import { type DispatchSignature, validateDispatchSignature } from "@/lib/dispatch-signature";
import { confirmDispatch } from "@/lib/warehouse-actions";

export function ConfirmDispatchButton({ dispatchId, version }: { dispatchId: string; version: string }) {
  const scansPending = usePendingScans(dispatchId);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const router = useRouter();
  const [recipientName, setRecipientName] = useState("");
  const [signature, setSignature] = useState<DispatchSignature>([]);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  function confirm() {
    if (scansPending || pending || done) return;
    setError("");
    if (recipientName.trim().length < 2 || !validateDispatchSignature(signature)) {
      setError("Escribe el nombre de quien retira y dibuja su firma.");
      return;
    }
    startTransition(async () => {
      try {
        const result = await confirmDispatch(dispatchId, { recipientName, signature, version });
        if (!result.ok) { setError(result.error); return; }
        setDone(true); dialog.current?.close(); router.refresh();
      } catch {
        setError("No se pudo confirmar. Conserva la firma e intenta nuevamente.");
      }
    });
  }
  return <>
    <button type="button" disabled={pending || done || scansPending} title={scansPending ? "Resuelve las lecturas pendientes" : undefined} onClick={() => { setError(""); dialog.current?.showModal(); }}
      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:opacity-60">
      <Check size={16} />{done ? "Salida confirmada" : scansPending ? "Lecturas pendientes" : "Confirmar salida"}
    </button>
    <dialog ref={dialog} className="invex-dialog" aria-labelledby={titleId} onCancel={(event) => { if (pending) event.preventDefault(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !pending) dialog.current?.close(); }}>
      <form className="invex-dialog-inner" onSubmit={(event) => { event.preventDefault(); confirm(); }}>
        <h2 id={titleId} className="text-xl font-semibold tracking-tight">Confirmar salida</h2>
        <p className="mt-2 text-sm text-ink-muted">La persona que retira firma aquí. Al confirmar se descontarán las existencias y el registro quedará cerrado.</p>
        <label className="mt-4 block text-xs font-semibold">Nombre de quien retira
          <input autoComplete="name" required minLength={2} maxLength={160} value={recipientName} disabled={pending} onChange={(event) => setRecipientName(event.target.value)}
            className="mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm" />
        </label>
        <div className="mt-4"><p className="mb-1.5 text-xs font-semibold">Firma de quien retira</p>
          <DispatchSignaturePad onChange={setSignature} disabled={pending} />
        </div>
        {error && <p role="alert" className="mt-3 text-xs text-red">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={pending} onClick={() => dialog.current?.close()} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold">Cancelar</button>
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white disabled:opacity-60">
            {pending ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{pending ? "Confirmando…" : "Confirmar salida"}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
