"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideInvexAccessAppeal } from "@/lib/access-appeal-actions";

export function AppealReview({ id }: { id: string }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  function decide(decision: "APPROVED" | "REJECTED") {
    setMessage("");
    startTransition(async () => {
      try {
        const result = await decideInvexAccessAppeal(id, decision, reason);
        if (!result.success) { setMessage(result.error ?? "No se pudo guardar."); return; }
        router.refresh();
      } catch { setMessage("No se pudo guardar. Intenta de nuevo."); }
    });
  }
  return <div className="mt-4 space-y-3 border-t border-line pt-4">
    <label className="block text-xs font-semibold">Respuesta para la cuenta
      <textarea required minLength={5} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)}
        className="mt-2 w-full rounded-xl border border-line bg-canvas p-3 text-sm" />
    </label>
    {message && <p role="alert" className="text-sm text-red">{message}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={pending || reason.trim().length < 5} onClick={() => decide("APPROVED")}
        className="min-h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50">Aprobar y restaurar</button>
      <button type="button" disabled={pending || reason.trim().length < 5} onClick={() => decide("REJECTED")}
        className="min-h-10 rounded-xl border border-line px-4 text-sm font-semibold disabled:opacity-50">Rechazar</button>
    </div>
  </div>;
}
