"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Barcode, Pencil, Trash2, X, PackagePlus, LoaderCircle } from "lucide-react";
import { archiveCatalogProduct, updateCatalogProduct } from "@/lib/catalog-actions";

type Product = {
  id: string; name: string; sku: string | null; category: string | null; unit: string;
  stock: string; lowStockThreshold: string; isActive: boolean; version: string; barcode: string | null;
};
const button = "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-line px-3 text-[11px] font-semibold text-ink-muted transition hover:border-brand/40 hover:text-brand";
const field = "mt-1.5 h-11 w-full rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-brand";

export function ProductCatalogRow({ product, canReceive }: { product: Product; canReceive: boolean }) {
  const router = useRouter();
  const titleId = useId();
  const [mode, setMode] = useState<"edit" | "archive" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const codeParams = new URLSearchParams({ producto: product.id });
  const entryParams = new URLSearchParams({ producto: product.id, ...(product.barcode ? { codigo: product.barcode } : {}) });
  function open(next: "edit" | "archive") { setError(""); setNotice(""); setConfirmed(false); setMode(next); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !mode) return;
    const form = new FormData(event.currentTarget);
    setPending(true); setError("");
    try {
      const result = mode === "archive"
        ? await archiveCatalogProduct({ id: product.id, version: product.version, confirmed })
        : await updateCatalogProduct({
          id: product.id, version: product.version, name: String(form.get("name") ?? ""),
          sku: String(form.get("sku") ?? ""), category: String(form.get("category") ?? ""),
          lowStockThreshold: String(form.get("threshold") ?? ""),
        });
      if (!result.ok) { setError(result.error); return; }
      setNotice(mode === "archive" ? "Producto eliminado del catálogo. Su historial se conserva." : "Producto actualizado.");
      setMode(null); router.refresh();
    } catch { setError("No recibimos la confirmación. Actualiza la página para verificar el estado."); }
    finally { setPending(false); }
  }
  return <article className="flex flex-col gap-3 px-4 py-4 sm:px-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="break-words text-sm font-semibold">{product.name}</h3><p className="mt-1 text-[11px] text-ink-muted">{product.sku ? `SKU ${product.sku} · ` : ""}{product.unit} · Stock {Number(product.stock).toLocaleString("es-VE", { maximumFractionDigits: 3 })}{product.category ? ` · ${product.category}` : ""}</p>
        {product.barcode && <p className="mt-1 break-all font-mono text-[11px] text-ink-muted">{product.barcode}</p>}</div>
      <span className={`rounded-full px-2 py-1 text-[10px] ${product.isActive ? "bg-green/10 text-green" : "bg-surface-soft text-ink-muted"}`}>{product.isActive ? "Activo" : "Eliminado del catálogo"}</span>
    </div>
    {product.isActive && <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={() => open("edit")}><Pencil className="size-3.5" />Editar</button>
      <Link className={button} href={`/codigos?${codeParams}`}><Barcode className="size-3.5" />Asociar o imprimir código</Link>
      {canReceive && <Link className={button} href={`/entradas-sin-orden?${entryParams}`}><PackagePlus className="size-3.5" />Registrar entrada</Link>}
      <button type="button" className={button} onClick={() => open("archive")}><Trash2 className="size-3.5" />Eliminar producto</button>
    </div>}
    {notice && <p role="status" className="text-xs text-green">{notice}</p>}
    {mode && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/55 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setMode(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby={titleId} className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-[26px] border border-line bg-surface p-5 shadow-card sm:rounded-[26px]">
        <header className="flex items-start justify-between gap-3"><div><h2 id={titleId} className="text-lg font-semibold">{mode === "edit" ? "Editar producto" : "Eliminar producto"}</h2><p className="mt-1 text-xs text-ink-muted">{product.name}</p></div>
          <button type="button" aria-label="Cerrar" disabled={pending} onClick={() => setMode(null)} className="grid size-9 place-items-center rounded-xl text-ink-muted hover:bg-surface-soft"><X className="size-4" /></button></header>
        <form onSubmit={submit} className="mt-4 space-y-3">
          {mode === "edit" ? <>
            <label className="block text-xs font-semibold">Nombre<input className={field} name="name" required minLength={2} maxLength={160} defaultValue={product.name} /></label>
            <label className="block text-xs font-semibold">SKU<input className={field} name="sku" maxLength={100} defaultValue={product.sku ?? ""} /></label>
            <label className="block text-xs font-semibold">Categoría<input className={field} name="category" maxLength={100} defaultValue={product.category ?? ""} /></label>
            <label className="block text-xs font-semibold">Aviso de stock mínimo<input className={field} name="threshold" type="number" min="0" max="99999999999.999" step="0.001" required defaultValue={product.lowStockThreshold} /></label>
            <p className="text-[11px] text-ink-muted">Unidad base: {product.unit}. Se conserva para mantener consistentes los movimientos.</p>
          </> : <>
            <p className="text-xs leading-5 text-ink-muted">El producto dejará de estar disponible para nuevas operaciones. Sus códigos y movimientos históricos se conservarán. Debe tener stock cero y no tener documentos pendientes.</p>
            <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required className="mt-0.5" />Confirmo que deseo eliminar este producto del catálogo.</label>
          </>}
          {error && <p role="alert" className="rounded-xl bg-red/5 p-3 text-xs text-red">{error}</p>}
          <footer className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" disabled={pending} onClick={() => setMode(null)} className={button}>Cancelar</button>
            <button disabled={pending || (mode === "archive" && !confirmed)} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white disabled:opacity-50 ${mode === "archive" ? "bg-red" : "bg-brand"}`}>
              {pending && <LoaderCircle className="size-4 animate-spin" />}{mode === "archive" ? "Eliminar producto" : "Guardar cambios"}
            </button>
          </footer>
        </form>
      </section>
    </div>}
  </article>;
}
