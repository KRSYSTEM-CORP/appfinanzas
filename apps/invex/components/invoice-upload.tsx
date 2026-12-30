"use client";

import { useId, useRef, useState } from "react";
import styles from "./invoice-form.module.css";
import { FileUp, LoaderCircle, Trash2 } from "lucide-react";
import { prepareInvoiceFile, type InvoiceUploadContentType } from "@/lib/compress-invoice";
import { emptyInvoiceFields, normalizeSupplierTaxId, validateInvoiceFields } from "@/lib/invoice-review";
import type { InvoiceFields } from "@/lib/invoice-extraction";

export type InvoiceAttachmentDraft = {
  objectKey: string; contentType: InvoiceUploadContentType; sizeBytes: number; invoiceFields: InvoiceFields;
};
type UploadUrlReply = Omit<InvoiceAttachmentDraft, "invoiceFields"> & { uploadUrl: string; expiresIn: number };
type AttachmentActionResult = void | { success: true } | { success: false; error?: string };
type Props = {
  purchaseOrderId: string;
  onUploaded: (attachment: InvoiceAttachmentDraft) => AttachmentActionResult | Promise<AttachmentActionResult>;
  disabled?: boolean;
};

function uploadWithProgress(url: string, file: File, onProgress: (value: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.timeout = 120_000;
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    };
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("R2 no aceptó el archivo."));
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new Error("No se pudo completar la carga. Intenta de nuevo."));
    xhr.send(file);
  });
}

export function InvoiceUpload({ purchaseOrderId, onUploaded, disabled = false }: Props) {
  const inputId = useId(), input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<InvoiceFields>(emptyInvoiceFields);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState(""), [error, setError] = useState("");

  async function selectFile(source: File) {
    if (file && !window.confirm("¿Descartar los datos de la factura actual y cargar otro archivo?")) return;
    setBusy(true); setError(""); setMessage(""); setFile(null); setFields(emptyInvoiceFields());
    try {
      const prepared = await prepareInvoiceFile(source);
      setFile(prepared.file);
      const response = await fetch("/api/invoices/extract", {
        method: "POST", headers: { "Content-Type": prepared.readFile.type }, body: prepared.readFile,
      });
      const result = await response.json();
      if (!response.ok || !result.fields) throw new Error(result.error || "No se pudo leer la factura.");
      setFields({ ...result.fields, descriptions: result.fields.descriptions?.length ? result.fields.descriptions : [""],
        quantities: result.fields.quantities?.length ? result.fields.quantities : [""] });
      setMessage("Revisa los datos reconocidos y completa los campos vacíos antes de adjuntar.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer la factura.");
      setMessage("Si el archivo está seleccionado, puedes completar los datos manualmente.");
    } finally { setBusy(false); }
  }

  function update(key: keyof Omit<InvoiceFields, "descriptions" | "quantities">, value: string) {
    setFields(current => ({ ...current, [key]: value }));
  }
  function updateLine(index: number, key: "descriptions" | "quantities", value: string) {
    setFields(current => ({ ...current, [key]: current[key].map((v, i) => i === index ? value : v) }));
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reviewed = validateInvoiceFields(fields);
    if (!file || !reviewed) { setError("Completa los datos fiscales, la fecha, los números y las cantidades de cada línea."); return; }
    setBusy(true); setError(""); setMessage(""); setProgress(0);
    try {
      const response = await fetch("/api/invoices/upload-url", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purchaseOrderId, contentType: file.type, sizeBytes: file.size }),
      });
      const payload = await response.json() as Partial<UploadUrlReply> & { error?: string };
      if (!response.ok || !payload.uploadUrl || !payload.objectKey || !payload.contentType)
        throw new Error(payload.error || "No se pudo iniciar la carga.");
      await uploadWithProgress(payload.uploadUrl, file, setProgress);
      const result = await onUploaded({ objectKey: payload.objectKey, contentType: payload.contentType,
        sizeBytes: file.size, invoiceFields: reviewed });
      if (result && !result.success) throw new Error(result.error || "No se pudo vincular la factura.");
      setFile(null); setFields(emptyInvoiceFields()); setMessage("Factura y datos guardados en el historial.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "No se pudo guardar la factura."); }
    finally { setBusy(false); setProgress(null); }
  }

  return <section className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-sm font-semibold">Adjuntar factura</h3>
        <p className="mt-1 text-xs text-ink-muted">Lee y revisa los datos antes de guardar el archivo en R2.</p></div>
      <input id={inputId} ref={input} type="file" className="sr-only" disabled={disabled || busy}
        accept="application/pdf,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
        onChange={event => { const source = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (source) void selectFile(source); }} />
      <button type="button" disabled={disabled || busy} onClick={() => input.current?.click()}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white disabled:opacity-50">
        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <FileUp className="size-4" />} {file ? "Cambiar archivo" : "Cargar factura"}
      </button>
    </div>
    {message && <p role="status" className="mt-3 text-sm text-ink-muted">{message}</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red">{error}</p>}
    {file && <form onSubmit={save} className={`mt-4 space-y-3 ${styles.form}`}>
      <fieldset disabled={busy || disabled} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["supplierName", "Proveedor", 160], ["supplierTaxId", "RIF del proveedor", 32],
            ["supplierTaxAddress", "Dirección fiscal", 300], ["invoiceDate", "Fecha de factura", 10],
            ["invoiceReference", "Número de factura", 100], ["controlNumber", "Número de control", 100],
          ] as const).map(([key, label, limit]) => <label key={key} className="block text-xs text-ink-muted">{label}
            <input required type={key === "invoiceDate" ? "date" : "text"} maxLength={limit} value={fields[key]}
              onChange={event => update(key, event.target.value)} onBlur={() => { if (key === "supplierTaxId") update(key, normalizeSupplierTaxId(fields[key])); }}
              className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink" />
          </label>)}
        </div>
        <h4 className="text-sm font-semibold">Productos de la factura</h4>
        {fields.descriptions.map((description, index) => <div key={index} className="invex-invoice-line grid grid-cols-[minmax(0,1fr)_4.5rem_2.5rem] items-end gap-2">
          <label className="text-xs text-ink-muted">Descripción<input required maxLength={500} value={description}
            onChange={event => updateLine(index, "descriptions", event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink" /></label>
          <label className="text-xs text-ink-muted">Cantidad<input required type="number" min="0.001" step="0.001"
            value={fields.quantities[index] ?? ""} onChange={event => updateLine(index, "quantities", event.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink" /></label>
          <button type="button" disabled={fields.descriptions.length <= 1} aria-label="Quitar línea"
            onClick={() => setFields(current => ({ ...current, descriptions: current.descriptions.filter((_, i) => i !== index),
              quantities: current.quantities.filter((_, i) => i !== index) }))}
            className="grid h-10 place-items-center rounded-lg border border-line text-ink-muted hover:text-red disabled:opacity-40"><Trash2 className="size-4" aria-hidden="true" /></button>
        </div>)}
        <button type="button" disabled={fields.descriptions.length >= 100}
          onClick={() => setFields(current => ({ ...current, descriptions: [...current.descriptions, ""], quantities: [...current.quantities, ""] }))}
          className="text-sm font-semibold text-brand">Agregar línea</button>
        <div className="flex gap-3">
          <button type="submit" className="min-h-10 rounded-xl bg-brand px-4 text-sm font-semibold text-white">Guardar factura</button>
          <button type="button" onClick={() => { setFile(null); setError(""); setMessage(""); }} className="text-sm text-ink-muted">Cancelar</button>
        </div>
      </fieldset>
    </form>}
    {progress !== null && <progress className="mt-3 w-full" value={progress} max={100} aria-label="Progreso de carga" />}
  </section>;
}
