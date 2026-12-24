"use client";

import Link from "next/link";
import { ArrowLeft, Barcode, Check, LoaderCircle, Plus, ShieldCheck } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BarcodeLabel } from "@/components/barcode-label";
import { createInternalBarcode } from "@/lib/warehouse-actions";

type ProductForBarcode = { id: string; name: string; sku: string | null; unit: string };
type ExistingBarcode = { code: string; packageLabel: string; unitFactor: number; isActive: boolean };

export function BarcodeGenerator({
  product,
  canManage,
  canReceive,
  initialCode,
  existingBarcode,
  returnTo,
}: {
  product: ProductForBarcode;
  canManage: boolean;
  canReceive: boolean;
  initialCode: string;
  existingBarcode: ExistingBarcode | null;
  returnTo: string | null;
}) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [code, setCode] = useState(initialCode);
  const [packageLabel, setPackageLabel] = useState("unidad");
  const [unitFactor, setUnitFactor] = useState("1");
  const [createdCode, setCreatedCode] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    startTransition(async () => {
      try {
        const result = await createInternalBarcode({
          operationId: operation.current ??= crypto.randomUUID(),
          productId: product.id,
          barcode: code.trim() || undefined,
          packageLabel,
          unitFactor,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        operation.current = null;
        const finalCode = result.code ?? code.trim();
        setCreatedCode(finalCode);
        setCode("");
        setPackageLabel("unidad");
        setUnitFactor("1");
        setSuccess("Código registrado. Ya puedes imprimir la etiqueta o volver al documento.");
        router.refresh();
      } catch {
        setError("No se pudo guardar el código. Revisa la conexión e intenta otra vez.");
      }
    });
  }

  return (
    <section className="overflow-hidden rounded-[22px] border border-line bg-surface shadow-card">
      <div className="flex items-start gap-3 border-b border-line px-4 py-4 sm:px-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Barcode className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">Código de barras</p>
          <h2 className="mt-1 truncate text-sm font-semibold">{product.name}</h2>
          <p className="mt-1 truncate text-[10px] text-ink-muted">{product.sku ? `SKU ${product.sku} · ` : ""}Unidad base: {product.unit}</p>
        </div>
      </div>

      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(250px,0.8fr)]">
        <div>
          {canManage ? <>
            <h3 className="text-xs font-semibold">Generar código interno</h3>
            <p className="mt-1 max-w-lg text-[11px] leading-5 text-ink-muted">Puedes guardar el código que acabas de escanear o dejarlo vacío para crear uno nuevo. La equivalencia convierte los empaques escaneados a la unidad base del producto.</p>
            <form onSubmit={submit} className="mt-4 space-y-3">
              <label className="block"><span className="mb-1.5 block text-[10px] font-medium text-ink-muted">Código alfanumérico</span><input value={code} onChange={(event) => setCode(event.target.value.slice(0, 128))} maxLength={128} placeholder="Vacío para generar automáticamente" className="h-11 w-full rounded-xl border border-line bg-surface px-3 font-mono text-sm outline-none focus:border-brand" /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="mb-1.5 block text-[10px] font-medium text-ink-muted">Presentación</span><input value={packageLabel} onChange={(event) => setPackageLabel(event.target.value.slice(0, 80))} maxLength={80} required placeholder="unidad, caja…" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" /></label>
                <label className="block"><span className="mb-1.5 block text-[10px] font-medium text-ink-muted">Unidades por escaneo</span><input value={unitFactor} onChange={(event) => setUnitFactor(event.target.value)} type="number" min="0.001" step="0.001" required inputMode="decimal" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand" /></label>
              </div>
              {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs text-red">{error}</p>}
              {success && <p role="status" className="flex items-start gap-2 rounded-xl border border-green/20 bg-green/5 px-3 py-2.5 text-xs leading-5 text-green"><Check className="mt-0.5 size-3.5 shrink-0" />{success}</p>}
              <button type="submit" disabled={pending || !packageLabel.trim()} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-60 sm:w-auto">
                {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
                {pending ? "Guardando código…" : "Guardar código"}
              </button>
            </form>
          </> : <div className="rounded-2xl border border-line bg-surface-soft/60 p-4">
            <p className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck className="size-4 text-green" />Consulta de códigos</p>
            <p className="mt-2 text-[11px] leading-5 text-ink-muted">Tu perfil puede buscar y consultar etiquetas. La generación de códigos internos está disponible para gerencia.</p>
          </div>}
          {canReceive && createdCode && <Link href={`/entradas-sin-orden?${new URLSearchParams({ producto: product.id, codigo: createdCode })}`} className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand hover:text-brand-deep">Registrar entrada de este producto</Link>}
          {returnTo && <Link href={returnTo} className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand hover:text-brand-deep"><ArrowLeft className="size-3.5" />Volver al documento</Link>}
        </div>

        <div className="rounded-2xl border border-line bg-surface-soft/45 p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-3"><div><h3 className="text-xs font-semibold">Etiqueta imprimible</h3><p className="mt-1 text-[10px] text-ink-muted">Formato adhesivo 50 × 30 mm</p></div><span className="rounded-full bg-surface px-2.5 py-1 text-[9px] font-medium text-ink-muted">CODE128</span></div>
          {createdCode ? <BarcodeLabel code={createdCode} productName={product.name} sku={product.sku ?? undefined} /> : existingBarcode ? <BarcodeLabel code={existingBarcode.code} productName={product.name} sku={product.sku ?? undefined} /> : initialCode ? <div className="rounded-xl border border-dashed border-line bg-surface px-3 py-4 text-center"><p className="font-mono text-xs font-semibold">{initialCode}</p><p className="mt-1 text-[10px] text-ink-muted">Regístralo para crear la etiqueta y asociarlo a este producto.</p></div> : <div className="grid min-h-[150px] place-items-center rounded-xl border border-dashed border-line bg-surface px-5 text-center"><div><span className="mx-auto grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><Barcode className="size-4" /></span><p className="mt-2 text-[10px] leading-4 text-ink-muted">La vista de impresión aparecerá al elegir o generar un código.</p></div></div>}
          {existingBarcode && <p className="mt-2 text-center text-[9px] text-ink-muted">{existingBarcode.packageLabel} · {existingBarcode.unitFactor} {product.unit} por escaneo{existingBarcode.isActive ? "" : " · Inactivo"}</p>}
        </div>
      </div>
    </section>
  );
}
