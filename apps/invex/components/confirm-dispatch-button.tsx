"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { confirmDispatch } from "@/lib/warehouse-actions";

export function ConfirmDispatchButton({ dispatchId }: { dispatchId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function confirm() {
    if (!window.confirm("¿Confirmar la salida? Las existencias del almacén se descontarán ahora.")) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await confirmDispatch(dispatchId);
        if (!result.ok) setError(result.error);
        else router.refresh();
      } catch {
        setError("No se pudo confirmar la salida. Revisa la conexión e intenta otra vez.");
      }
    });
  }
  return <div className="text-right"><button type="button" onClick={confirm} disabled={pending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60"><Check className="size-4" />{pending ? "Confirmando…" : "Confirmar salida"}</button>{error && <p role="alert" className="mt-2 max-w-sm text-xs text-red">{error}</p>}</div>;
}
