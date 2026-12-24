"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Barcode, Check, LoaderCircle, PackagePlus, Printer, X } from "lucide-react";
import { BarcodeCapture, type BarcodeScanSource } from "@/components/barcode-capture";
import { createInvexProduct } from "@/lib/actions";

type CreatedProduct = { id: string; barcode: string; generatedBarcode: boolean };

export function ProductCreateDialog({ canReceive = false }: { canReceive?: boolean }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const operationRef = useRef<string | null>(null);
  const formId = useId();
  const dialogTitleId = useId();
  const missingBarcodeTitleId = useId();
  const [open, setOpen] = useState(false);
  const [missingBarcodeOpen, setMissingBarcodeOpen] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [scanSource, setScanSource] = useState<BarcodeScanSource | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<CreatedProduct | null>(null);

  function closeDialog() {
    if (pending) return;
    setOpen(false);
    setMissingBarcodeOpen(false);
    setBarcode("");
    setScanSource(null);
    setError("");
    setCreated(null);
    operationRef.current = null;
  }

  async function submitProduct(generateInternalBarcode: boolean) {
    const form = formRef.current;
    if (!form || pending || !form.reportValidity()) return;

    if (!globalThis.crypto?.randomUUID) {
      setError("Abre Invex mediante una conexión segura para registrar productos.");
      return;
    }
    const formData = new FormData(form);
    operationRef.current ??= crypto.randomUUID();
    formData.set("operationId", operationRef.current);
    if (barcode.trim()) formData.set("barcode", barcode.trim());
    else formData.delete("barcode");
    if (generateInternalBarcode) formData.set("generateInternalBarcode", "on");
    else formData.delete("generateInternalBarcode");

    setPending(true);
    setError("");
    try {
      const result = await createInvexProduct(formData);
      if (!result.success) {
        setError(result.error);
        return;
      }
      if (!result.productId || !result.barcode) {
        setError("El producto se registró, pero no recibimos su código. Actualiza la página para continuar.");
        return;
      }
      setCreated({ id: result.productId, barcode: result.barcode, generatedBarcode: Boolean(result.generatedBarcode) });
      setMissingBarcodeOpen(false);
      router.refresh();
    } catch {
      setError("No recibimos la confirmación. Reintenta sin cerrar el formulario para evitar duplicados.");
    } finally {
      setPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!barcode.trim()) {
      setMissingBarcodeOpen(true);
      return;
    }
    void submitProduct(false);
  }

  function handleScan(code: string, source: BarcodeScanSource) {
    setBarcode(code);
    setScanSource(source);
    setError("");
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-xs font-semibold text-ink transition hover:border-brand/40 hover:bg-brand/5 hover:text-brand">
        <PackagePlus className="size-4" />Registrar producto
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
          <section role="dialog" aria-modal="true" aria-labelledby={dialogTitleId} className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-[26px] border border-line bg-surface text-ink shadow-card sm:rounded-[26px]">
            <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface/95 px-4 py-4 backdrop-blur sm:px-6">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><PackagePlus className="size-5" /></span>
                <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">Catálogo de Invex</p><h2 id={dialogTitleId} className="mt-1 text-lg font-semibold tracking-tight">Registrar producto</h2><p className="mt-1 max-w-lg text-xs leading-5 text-ink-muted">Crea el producto para poder incluirlo en compras y registrar su entrada al almacén.</p></div>
              </div>
              <button type="button" onClick={closeDialog} disabled={pending} aria-label="Cerrar" className="grid size-9 shrink-0 place-items-center rounded-xl text-ink-muted transition hover:bg-surface-soft hover:text-ink disabled:opacity-50"><X className="size-4" /></button>
            </header>

            {created ? (
              <div className="px-4 py-8 text-center sm:px-8 sm:py-10">
                <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-green/10 text-green"><Check className="size-6" /></span>
                <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-green">Producto registrado</p>
                <h3 className="mt-1 text-xl font-semibold tracking-tight">Ya puedes agregarlo a una compra</h3>
                <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-ink-muted">{created.generatedBarcode ? "Asignamos un código interno para identificar y escanear este producto." : "El código escaneado quedó asociado al producto."}</p>
                <div className="mx-auto mt-5 flex max-w-sm items-center justify-center gap-2 rounded-2xl border border-line bg-surface-soft/70 px-4 py-3"><Barcode className="size-4 shrink-0 text-brand" /><span className="break-all font-mono text-sm font-semibold tracking-wider">{created.barcode}</span></div>
                <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
                  <Link href={`/codigos?producto=${encodeURIComponent(created.id)}`} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white transition hover:bg-brand-deep"><Printer className="size-4" />Ver e imprimir etiqueta</Link>
                  {canReceive && <Link href={`/entradas-sin-orden?${new URLSearchParams({ producto: created.id, codigo: created.barcode })}`} className="inline-flex h-11 items-center justify-center rounded-xl border border-brand/30 px-4 text-xs font-semibold text-brand hover:bg-brand/5">Registrar entrada</Link>}
                  <button type="button" onClick={closeDialog} className="h-11 rounded-xl border border-line px-4 text-xs font-semibold transition hover:bg-surface-soft">Listo</button>
                </div>
              </div>
            ) : (
              <div className="space-y-5 px-4 py-5 sm:px-6 sm:py-6">
                <form id={formId} ref={formRef} onSubmit={handleSubmit}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block sm:col-span-2"><span className="mb-1.5 block text-[11px] font-semibold text-ink">Nombre del producto <span className="text-red">*</span></span><input name="name" required minLength={2} maxLength={160} autoComplete="off" placeholder="Ej. Café molido 250 g" className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-sm outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>
                    <label className="block"><span className="mb-1.5 block text-[11px] font-semibold text-ink">SKU <span className="font-normal text-ink-muted">(opcional)</span></span><input name="sku" maxLength={80} autoComplete="off" placeholder="Código interno o referencia" className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-xs outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>
                    <label className="block"><span className="mb-1.5 block text-[11px] font-semibold text-ink">Categoría <span className="font-normal text-ink-muted">(opcional)</span></span><input name="category" maxLength={80} autoComplete="off" placeholder="Ej. Bebidas" className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-xs outline-none transition placeholder:text-ink-muted/70 focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>
                    <label className="block"><span className="mb-1.5 block text-[11px] font-semibold text-ink">Unidad de medida</span><select name="unit" defaultValue="unidad" className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-xs outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"><option value="unidad">Unidad</option><option value="pieza">Pieza</option><option value="caja">Caja</option><option value="paquete">Paquete</option><option value="kg">Kilogramo (kg)</option><option value="g">Gramo (g)</option><option value="litro">Litro</option><option value="ml">Mililitro (ml)</option><option value="metro">Metro</option></select></label>
                    <label className="block"><span className="mb-1.5 block text-[11px] font-semibold text-ink">Aviso cuando queden</span><div className="relative"><input name="lowStockThreshold" type="number" min="0" max="999999999" step="0.001" defaultValue="0" inputMode="decimal" className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 pr-16 text-xs tabular outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-ink-muted">unidades</span></div></label>
                    <input type="hidden" name="barcode" value={barcode} />
                  </div>
                </form>

                <div className="space-y-2.5">
                  <div className="flex items-end justify-between gap-3"><div><label className="text-[11px] font-semibold text-ink">Código de barras</label><p className="mt-1 text-[10px] leading-4 text-ink-muted">Escanea con la cámara del teléfono o con un lector físico.</p></div>{barcode && <button type="button" onClick={() => { setBarcode(""); setScanSource(null); }} className="shrink-0 text-[10px] font-semibold text-ink-muted underline decoration-line underline-offset-4 hover:text-ink">Quitar código</button>}</div>
                  <BarcodeCapture label={barcode ? "Código capturado" : "Escanea el código del producto"} onScan={handleScan} compact autoFocus={false} disabled={pending} />
                  {barcode && <p className="flex items-center gap-1.5 rounded-xl border border-green/20 bg-green/5 px-3 py-2 text-[10px] text-green"><Check className="size-3.5 shrink-0" /><span>Código detectado: <strong className="font-mono">{barcode}</strong>{scanSource === "CAMERA" ? " · cámara" : scanSource === "SCANNER" ? " · lector" : ""}</span></p>}
                </div>

                {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs leading-5 text-red">{error}</p>}

                <footer className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
                  <button type="button" onClick={closeDialog} disabled={pending} className="h-11 rounded-xl border border-line px-4 text-xs font-semibold transition hover:bg-surface-soft disabled:opacity-50">Cancelar</button>
                  <button type="submit" form={formId} disabled={pending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:cursor-wait disabled:opacity-65">{pending ? <><LoaderCircle className="size-4 animate-spin" />Guardando…</> : <><PackagePlus className="size-4" />Guardar producto</>}</button>
                </footer>
              </div>
            )}

            {missingBarcodeOpen && !created && (
              <div className="fixed inset-0 z-[95] flex items-center justify-center bg-ink/55 p-4 backdrop-blur-[2px]" role="alertdialog" aria-modal="true" aria-labelledby={missingBarcodeTitleId}>
                <section className="w-full max-w-md rounded-[24px] border border-line bg-surface p-5 text-ink shadow-card sm:p-6">
                  <span className="grid size-10 place-items-center rounded-xl bg-amber/10 text-amber"><AlertTriangle className="size-5" /></span>
                  <p className="mt-4 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber">Identificación requerida</p>
                  <h3 id={missingBarcodeTitleId} className="mt-1 text-lg font-semibold tracking-tight">Producto sin código de barra</h3>
                  <p className="mt-2 text-xs leading-5 text-ink-muted">Antes de registrar el producto, Invex puede crear un código interno único. Después podrás imprimir la etiqueta y pegarla en el producto o en su caja.</p>
                  <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setMissingBarcodeOpen(false)} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Volver al formulario</button><button type="button" onClick={() => void submitProduct(true)} disabled={pending} className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60">{pending ? <LoaderCircle className="size-4 animate-spin" /> : <Barcode className="size-4" />}Generar código y registrar</button></div>
                </section>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
