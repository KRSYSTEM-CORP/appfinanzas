"use client";

import { useId, useRef, useState } from "react";
import { Check, FileUp, LoaderCircle, TriangleAlert } from "lucide-react";
import { prepareInvoiceFile, type InvoiceUploadContentType } from "@/lib/compress-invoice";

export type InvoiceAttachmentDraft = {
  objectKey: string;
  contentType: InvoiceUploadContentType;
  sizeBytes: number;
};

type UploadUrlReply = InvoiceAttachmentDraft & {
  uploadUrl: string;
  expiresIn: number;
};

type AttachmentActionResult = void | { success: true } | { success: false; error?: string };

type InvoiceUploadProps = {
  purchaseOrderId: string;
  onUploaded: (attachment: InvoiceAttachmentDraft) => AttachmentActionResult | Promise<AttachmentActionResult>;
  disabled?: boolean;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function uploadWithProgress(
  uploadUrl: string,
  file: File,
  onProgress: (value: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.timeout = 120_000;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("R2 no aceptó el archivo. Vuelve a intentar."));
    };
    xhr.onerror = () => reject(new Error("No se pudo conectar con el almacenamiento. Revisa la conexión e intenta otra vez."));
    xhr.ontimeout = () => reject(new Error("La carga tardó demasiado. Vuelve a intentar."));
    xhr.onabort = () => reject(new Error("La carga se canceló."));
    xhr.send(file);
  });
}

export function InvoiceUpload({ purchaseOrderId, onUploaded, disabled = false }: InvoiceUploadProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [fileName, setFileName] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setPending(true);
    setProgress(0);
    setFileName(file.name);
    setMessage(null);
    setError(null);

    try {
      const prepared = await prepareInvoiceFile(file);
      const response = await fetch("/api/invoices/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseOrderId,
          contentType: prepared.file.type,
          sizeBytes: prepared.file.size,
        }),
      });
      const payload = await response.json().catch(() => null) as (UploadUrlReply & { error?: string }) | null;
      if (!response.ok || !payload?.uploadUrl || !payload.objectKey) {
        throw new Error(payload?.error || "No se pudo iniciar la carga de la factura.");
      }

      await uploadWithProgress(payload.uploadUrl, prepared.file, setProgress);
      const attachment: InvoiceAttachmentDraft = {
        objectKey: payload.objectKey,
        contentType: payload.contentType,
        sizeBytes: prepared.file.size,
      };
      try {
        const result = await onUploaded(attachment);
        if (result && !result.success) throw new Error(result.error || "No se pudo vincular la factura a la orden.");
      } catch (cause) {
        const detail = cause instanceof Error ? ` ${cause.message}` : "";
        throw new Error(`La factura llegó al almacenamiento, pero no se pudo vincular a la orden.${detail}`);
      }

      setProgress(100);
      setMessage(prepared.wasCompressed
        ? `Imagen optimizada de ${formatBytes(prepared.originalSizeBytes)} a ${formatBytes(prepared.file.size)} y vinculada a la orden.`
        : `Factura cargada (${formatBytes(prepared.file.size)}) y vinculada a la orden.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo cargar la factura.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5" aria-labelledby={`${inputId}-title`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand" aria-hidden="true">
            <FileUp className="size-5" />
          </span>
          <div className="min-w-0">
            <h3 id={`${inputId}-title`} className="text-sm font-semibold text-ink">Adjuntar factura</h3>
            <p className="mt-1 text-xs leading-5 text-ink-muted">PDF hasta 16 MB o imagen comprimida hasta 8 MB. El archivo se guarda fuera de la base de datos.</p>
          </div>
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
          className="sr-only"
          disabled={disabled || pending}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void handleFile(file);
          }}
        />
        <button
          type="button"
          disabled={disabled || pending || !purchaseOrderId}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileUp className="size-4" aria-hidden="true" />}
          {pending ? "Cargando factura…" : "Seleccionar archivo"}
        </button>
      </div>

      {pending && (
        <div className="mt-4" aria-live="polite">
          <div className="mb-1.5 flex items-center justify-between gap-3 text-[11px]">
            <span className="truncate text-ink-muted">{fileName}</span>
            <span className="tabular font-semibold text-ink">{progress}%</span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-surface-soft"
            role="progressbar"
            aria-label="Progreso de carga de la factura"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {message && !pending && (
        <p className="mt-3 flex items-start gap-2 text-xs text-green" role="status">
          <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </p>
      )}
      {error && !pending && (
        <p className="mt-3 flex items-start gap-2 text-xs text-red" role="alert">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </section>
  );
}
