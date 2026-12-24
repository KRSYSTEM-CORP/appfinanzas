"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { removeDispatchItem, removeManualReceiptItem, removeReceiptItem } from "@/lib/warehouse-actions";

export function RemoveDraftLineButton({ documentType, documentId, itemId }: { documentType: "receipt" | "manual" | "dispatch"; documentId: string; itemId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function remove() {
    setError("");
    startTransition(async () => {
      try {
        const result = documentType === "receipt"
          ? await removeReceiptItem(documentId, itemId)
          : documentType === "manual" ? await removeManualReceiptItem(documentId, itemId) : await removeDispatchItem(documentId, itemId);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        router.refresh();
      } catch {
        setError("No se pudo quitar la línea. Vuelve a intentar.");
      }
    });
  }
  return <div className="text-right"><button type="button" onClick={remove} disabled={pending} aria-label="Quitar del borrador" title="Quitar del borrador" className="grid size-8 place-items-center rounded-lg text-ink-muted transition hover:bg-red/10 hover:text-red disabled:opacity-50"><Trash2 className="size-3.5" /></button>{error && <p role="alert" className="mt-1 text-[10px] text-red">{error}</p>}</div>;
}
