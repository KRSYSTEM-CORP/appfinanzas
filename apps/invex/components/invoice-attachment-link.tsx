"use client";

import { useState } from "react";
import { FileText, LoaderCircle } from "lucide-react";

export function InvoiceAttachmentLink({ attachmentId, contentType }: { attachmentId: string; contentType: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function openInvoice() {
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/invoices/attachments/${encodeURIComponent(attachmentId)}/download-url`, { cache: "no-store" });
      const payload = await response.json().catch(() => null) as { downloadUrl?: string; error?: string } | null;
      if (!response.ok || !payload?.downloadUrl) throw new Error(payload?.error || "No se pudo abrir la factura.");
      window.location.assign(payload.downloadUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo abrir la factura.");
    } finally {
      setPending(false);
    }
  }
  const typeLabel = contentType === "application/pdf" ? "PDF" : "Imagen";
  return <div className="text-right"><button type="button" onClick={openInvoice} disabled={pending} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[11px] font-semibold hover:bg-surface-soft disabled:opacity-60">{pending ? <LoaderCircle className="size-3.5 animate-spin" /> : <FileText className="size-3.5" />}{pending ? "Abriendo…" : `Ver ${typeLabel}`}</button>{error && <p role="alert" className="mt-1 max-w-xs text-[10px] text-red">{error}</p>}</div>;
}
