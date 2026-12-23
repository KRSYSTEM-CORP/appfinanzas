"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { confirmReceipt } from "@/lib/warehouse-actions";

export function ConfirmReceiptButton({ receiptId }: { receiptId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function confirm() {
    if (!window.confirm("¿Confirmar la entrada? Las existencias de KR POS se actualizarán ahora.")) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await confirmReceipt(receiptId);
        if (!result.ok) setError(result.error);
        else router.refresh();
      } catch {
        setError("No se pudo confirmar la entrada. Revisa la conexión e intenta otra vez.");
      }
    });
  }
  return <div className="text-right"><button type="button" onClick={confirm} disabled={pending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-green px-4 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"><Check className="size-4" />{pending ? "Confirmando…" : "Confirmar entrada"}</button>{error && <p role="alert" className="mt-2 max-w-sm text-xs text-red">{error}</p>}</div>;
}
