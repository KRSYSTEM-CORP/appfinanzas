"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { prepareInvoiceFile } from "@/lib/compress-invoice";
import { discardInvoiceDraft, invoiceDraftHasData, type InvoiceDraft } from "@/lib/invoice-draft";
import { attachPreparedInvoice } from "@/lib/invoice-client";
import type { InvoiceFields } from "@/lib/invoice-extraction";
import { normalizeSupplierTaxId } from "@/lib/invoice-review";
import { createPurchaseOrder, searchManualReceiptProducts } from "@/lib/warehouse-actions";

type ProductOption = { id: string; name: string; sku: string | null; unit: string };
type Line = { productId: string; quantity: string; description?: string };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type ExistingOrder = { id: string; version: string; supplier: string; taxId: string; taxAddress: string;
  invoiceDate: string; reference: string; control: string; orderDate: string; notes: string; lines: Line[] };

export function PurchaseOrderForm({ products, existing }: { products: ProductOption[]; existing?: ExistingOrder }) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [supplier,setSupplier]=useState(existing?.supplier ?? ""),[invoiceDate,setInvoiceDate]=useState(existing?.invoiceDate ?? ""),[reference,setReference]=useState(existing?.reference ?? ""),[control,setControl]=useState(existing?.control ?? "");
  const [taxId,setTaxId]=useState(existing?.taxId ?? ""),[taxAddress,setTaxAddress]=useState(existing?.taxAddress ?? "");
  const [invoice,setInvoice]=useState<File|null>(null),[reading,setReading]=useState(false),[readMessage,setReadMessage]=useState("");
  function currentInvoiceDraft(): InvoiceDraft {
    return {supplier,taxId,taxAddress,invoiceDate,reference,control,lines,hasFile:Boolean(invoice)};
  }
  function clearInvoiceDraft(): boolean {
    const draft=currentInvoiceDraft();
    const approved=!invoiceDraftHasData(draft) || window.confirm("Se descartarán los datos del proveedor, factura y todas las líneas del formulario. La fecha de compra y la nota se conservarán. ¿Continuar?");
    const next=discardInvoiceDraft(draft,approved);
    if(next===draft) return false;
    setSupplier(next.supplier);setInvoiceDate(next.invoiceDate);setReference(next.reference);
    setControl(next.control);setTaxId("");setTaxAddress("");setLines(next.lines);setInvoice(null);
    return true;
  }
  async function readInvoice(file:File) {
    setReading(true);setReadMessage("");
    try {
      const prepared=await prepareInvoiceFile(file);
      if(!clearInvoiceDraft()) return;
      setInvoice(prepared.file);
      const response=await fetch("/api/invoices/extract",{method:"POST",headers:{"Content-Type":prepared.file.type},body:prepared.file});
      const result=await response.json();
      if(!response.ok || !result.fields) {setReadMessage(result.error || "Completa los datos manualmente.");return;}
      const f=result.fields as InvoiceFields;
      if(f.supplierName) setSupplier(f.supplierName);
      if(f.supplierTaxId) setTaxId(f.supplierTaxId);
      if(f.supplierTaxAddress) setTaxAddress(f.supplierTaxAddress);
      if(f.invoiceDate) setInvoiceDate(f.invoiceDate);
      if(f.invoiceReference) setReference(f.invoiceReference);
      if(f.controlNumber) setControl(f.controlNumber);
      if(f.descriptions.length) setLines(current=>{
        const existing=current.length===1 && !current[0].productId && !current[0].description ? [] : current;
        return [...existing,...f.descriptions.slice(0,100-existing.length).map((description,i)=>({
          productId: options.find(product => normalize(product.name) === normalize(description) ||
            (product.sku && normalize(product.sku) === normalize(description)))?.id ?? "",
          quantity:f.quantities?.[i] || "",description
        }))];
      });
      const missing = [!f.supplierName && "proveedor", !f.supplierTaxId && "RIF", !f.supplierTaxAddress && "dirección fiscal",
        !f.invoiceDate && "fecha", !f.invoiceReference && "número de factura", !f.controlNumber && "control",
        !f.descriptions.length && "productos", f.quantities.some(q => !q) && "cantidades"].filter(Boolean);
      setReadMessage(missing.length ? `Revisa y completa los campos no reconocidos: ${missing.join(", ")}.` :
        "Datos reconocidos. Revisa las cantidades y selecciona el producto del catálogo para cada descripción.");
    } catch {setReadMessage("No se pudo leer el archivo. Puedes completar la orden manualmente.");}
    finally {setReading(false);}
  }
  const [lines, setLines] = useState<Line[]>(existing?.lines ?? [{ productId: "", quantity: "1" }]);
  const [options, setOptions] = useState(products);
  const [query, setQuery] = useState("");
  const [searchMessage, setSearchMessage] = useState("");
  const [searching, startSearch] = useTransition();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function updateLine(index: number, patch: Partial<Line>) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  }

  function searchProducts() {
    setSearchMessage("");
    startSearch(async () => {
      try {
        const result = await searchManualReceiptProducts(query);
        if (!result.ok) { setSearchMessage(result.error); return; }
        setOptions((current) => [...new Map([...current, ...result.products].map((product) => [product.id, product])).values()]);
        setSearchMessage(result.products.length ? "Productos encontrados disponibles en las listas." : "No encontramos productos con ese nombre o SKU.");
      } catch { setSearchMessage("No se pudo buscar el producto. Intenta de nuevo."); }
    });
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    if(invoice) data.set("invoiceProvided","1");
    if(existing) { data.set("existingOrderId", existing.id); data.set("orderVersion", existing.version); }
    data.set("operationId", operation.current ??= crypto.randomUUID());
    lines.forEach((line) => {
      if (!line.productId) return;
      data.append("productId", line.productId);
      data.append("quantity", line.quantity);
      data.append("invoiceDescription",line.description || "");
    });
    startTransition(async () => {
      try {
        const result = await createPurchaseOrder(data);
        if (result.ok && result.id) {
          operation.current = null;
          let attached=true;
          if(invoice) {try {attached=await attachPreparedInvoice(result.id,invoice,{
            supplierName:supplier,supplierTaxId:taxId,supplierTaxAddress:taxAddress,invoiceDate,
            invoiceReference:reference,controlNumber:control,descriptions:lines.map(l=>l.description || ""),
            quantities:lines.map(l=>l.quantity),
          });} catch {attached=false;}}
          router.push(`/ordenes/${result.id}${attached?"":"?attachment=pending"}`);
          router.refresh();
        } else if (!result.ok) setError(result.error);
        else setError("La orden se guardó, pero no se pudo abrir su detalle.");
      } catch {
        setError("No se pudo guardar la orden. Revisa la conexión e intenta otra vez.");
      }
    });
  }

  return (
    <form onSubmit={submit}><fieldset disabled={reading || pending} className="space-y-4">
      <section className="rounded-xl border border-line bg-surface-soft p-4">
        <label className="block text-sm font-semibold">Cargar factura PDF o imagen
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif" disabled={reading || pending} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f) void readInvoice(f);}} className="mt-2 block w-full text-sm"/>
        </label>
        <p className="mt-1 text-xs text-ink-muted">Se intentará leer el documento y se adjuntará al guardar la orden.</p>
        {reading && <p role="status" className="mt-2 text-sm">Leyendo factura…</p>}
        {readMessage && <p role="status" className="mt-2 text-sm">{readMessage}</p>}
        {invoice && <button type="button" onClick={()=>{if(clearInvoiceDraft()) setReadMessage("Archivo y datos de factura retirados.");}} className="mt-2 text-sm text-brand">Retirar archivo</button>}
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Proveedor</span><input name="supplierName" value={supplier} onChange={e=>setSupplier(e.target.value)} required maxLength={160} placeholder="Nombre del proveedor" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand" /></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">RIF del proveedor</span><input name="supplierTaxId" value={taxId} onChange={e=>setTaxId(e.target.value.toUpperCase())} onBlur={()=>setTaxId(normalizeSupplierTaxId(taxId))} required={Boolean(invoice)} maxLength={32} placeholder="J-12345678-9" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm" /></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Dirección fiscal del proveedor</span><input name="supplierTaxAddress" value={taxAddress} onChange={e=>setTaxAddress(e.target.value)} required={Boolean(invoice)} maxLength={300} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm" /></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Fecha de compra</span><input name="orderDate" type="date" defaultValue={existing?.orderDate ?? new Date().toISOString().slice(0, 10)} required className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand" /></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Número de factura</span><input name="invoiceReference" required={Boolean(invoice)} value={reference} onChange={e=>setReference(e.target.value)} maxLength={100} placeholder="Número de factura" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand" /></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Fecha de factura</span><input name="invoiceDate" required={Boolean(invoice)} type="date" value={invoiceDate} onChange={e=>setInvoiceDate(e.target.value)} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm"/></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Número de control</span><input name="controlNumber" required={Boolean(invoice)} value={control} onChange={e=>setControl(e.target.value)} maxLength={100} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm"/></label>
        <label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Nota <span className="font-normal">(opcional)</span></span><input name="notes" defaultValue={existing?.notes ?? ""} maxLength={2000} placeholder="Detalle para el historial" className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand" /></label>
      </div>

      <div className="border-t border-line pt-4">
        <div className="mb-2 flex items-center justify-between gap-3"><div><h3 className="text-xs font-semibold">Productos y cantidades</h3><p className="mt-0.5 text-[10px] text-ink-muted">La orden se guarda como historial. El inventario cambia al confirmar la recepción.</p></div><button type="button" onClick={() => setLines((current) => current.length < 100 ? [...current, { productId: "", quantity: "1" }] : current)} disabled={lines.length >= 100} className="h-9 rounded-lg border border-line px-3 text-[11px] font-semibold text-ink hover:bg-surface-soft">Agregar línea</button></div>
        <div className="mb-3 flex gap-2">
          <input aria-label="Buscar producto por nombre o SKU" value={query} maxLength={100} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); searchProducts(); } }}
            placeholder="Buscar otro producto por nombre o SKU" className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-xs" />
          <button type="button" onClick={searchProducts} disabled={searching || query.trim().length < 2} className="rounded-xl border border-line px-3 text-xs font-semibold disabled:opacity-50">Buscar</button>
        </div>
        {searchMessage && <p role="status" className="mb-2 text-xs text-ink-muted">{searchMessage}</p>}
        <div className="space-y-2.5">
          {lines.map((line, index) => (
            <div key={index} className="grid gap-2 rounded-xl bg-surface-soft/60 p-2.5 sm:grid-cols-[minmax(0,1fr)_130px_42px] sm:items-end">
              {(invoice || line.description) && <label className="block text-xs text-ink-muted">Descripción de factura<input required={Boolean(invoice)} value={line.description ?? ""} maxLength={500} onChange={e=>updateLine(index,{description:e.target.value})} className="mt-1 h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm"/></label>}
              <label className="block min-w-0"><span className="sr-only">Producto {index + 1}</span><select value={line.productId} onChange={(event) => updateLine(index, { productId: event.target.value })} required className="h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-xs outline-none focus:border-brand"><option value="">Seleccionar producto</option>{options.map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ""}</option>)}</select></label>
              <label className="block"><span className="mb-1 block text-[10px] text-ink-muted">Cantidad</span><input value={line.quantity} onChange={(event) => updateLine(index, { quantity: event.target.value })} type="number" min="0.001" step="0.001" required inputMode="decimal" className="h-10 w-full rounded-lg border border-line bg-surface px-2.5 text-xs outline-none focus:border-brand" /></label>
              <button type="button" aria-label="Quitar línea" onClick={() => setLines((current) => current.length > 1 ? current.filter((_, lineIndex) => lineIndex !== index) : current)} className="h-10 rounded-lg border border-line bg-surface text-sm text-ink-muted hover:text-red">×</button>
            </div>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs text-red">{error}</p>}
      <div className="flex justify-end border-t border-line pt-4"><button type="submit" disabled={pending || reading || products.length === 0} className="h-11 rounded-xl bg-brand px-5 text-xs font-semibold text-white transition hover:bg-brand-deep disabled:cursor-not-allowed disabled:opacity-50">{pending ? "Guardando…" : existing ? "Guardar datos de factura" : "Guardar orden"}</button></div>
      {products.length === 0 && <p className="text-xs text-amber">No hay productos activos con control de existencias en esta sucursal.</p>}
    </fieldset></form>
  );
}
