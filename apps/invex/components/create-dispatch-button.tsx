"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { createDispatch } from "@/lib/warehouse-actions";

export function CreateDispatchButton({ warehouseId }: { warehouseId?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function open() {
    setError("");
    startTransition(async () => {
      try {
        const result = await createDispatch({ warehouseId });
        if (result.ok && result.id) {
          router.push(`/salidas/${result.id}`);
          router.refresh();
        } else if (!result.ok) setError(result.error);
        else setError("La salida se guardó, pero no se pudo abrir.");
      } catch {
        setError("No se pudo preparar la salida. Revisa la conexión e intenta otra vez.");
      }
    });
  }
  return <div><button type="button" onClick={open} disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60"><Plus className="size-4" />{pending ? "Preparando…" : "Nueva salida"}</button>{error && <p role="alert" className="mt-2 text-xs text-red">{error}</p>}</div>;
}
