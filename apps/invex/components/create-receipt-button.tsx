"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine } from "lucide-react";
import { createReceipt } from "@/lib/warehouse-actions";

export function CreateReceiptButton({ purchaseOrderId }: { purchaseOrderId: string }) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function open() {
    setError("");
    startTransition(async () => {
      try {
        const result = await createReceipt({ purchaseOrderId, operationId: operation.current ??= crypto.randomUUID() });
        if (result.ok && result.id) {
          operation.current = null;
          router.push(`/recepciones/${result.id}`);
          router.refresh();
        } else if (!result.ok) setError(result.error);
        else setError("La recepción se guardó, pero no se pudo abrir.");
      } catch {
        setError("No se pudo preparar la recepción. Revisa la conexión e intenta otra vez.");
      }
    });
  }
  return <div className="text-right"><button type="button" onClick={open} disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60"><ArrowDownToLine className="size-4" />{pending ? "Preparando…" : "Preparar recepción"}</button>{error && <p role="alert" className="mt-2 max-w-xs text-xs text-red">{error}</p>}</div>;
}
