"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ScanReview } from "@/components/scan-review";
import { searchManualReceiptProducts } from "@/lib/warehouse-actions";

type ProductChoice = { id: string; name: string; sku: string | null; unit: string };
type ReceiptProps = {
  receiptId: string; actor: string; savedIds: string[]; products: ProductChoice[]; mode?: "purchase" | "manual"; initialCode?: string;
};

export function ReceiptScanPanel({ actor, savedIds, receiptId, products, mode = "purchase", initialCode }: ReceiptProps) {
  return <ScanReview key={receiptId} id={receiptId} actor={actor} savedIds={savedIds} mode={mode} initialCode={initialCode}
    unknown={(code, close) => <AssignCode receiptId={receiptId} products={products} mode={mode} unknownCode={code} close={close} />} />;
}

function AssignCode({ receiptId, products, mode, unknownCode, close }: Omit<ReceiptProps,"actor" | "savedIds"> & { unknownCode: string; close: () => void }) {
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<ProductChoice[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [pending, startTransition] = useTransition();

  function findProduct() {
    setSearchError("");
    startTransition(async () => {
      try {
        const result = await searchManualReceiptProducts(search);
        if (!result.ok) { setSearchError(result.error); return; }
        setSearchResults(result.products);
        setSelectedProductId("");
      } catch { setSearchError("No se pudo buscar el producto."); }
    });
  }

  const barcodeHref = selectedProductId
    ? `/codigos?producto=${encodeURIComponent(selectedProductId)}${unknownCode ? `&codigo=${encodeURIComponent(unknownCode)}` : ""}&returnTo=${encodeURIComponent(mode === "manual" ? `/entradas-sin-orden/${receiptId}` : `/recepciones/${receiptId}`)}`
    : "#";

  return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="unknown-barcode-title">
          <div className="invex-scan-dialog max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5">
            <p className="text-[10px] font-medium text-amber">Producto sin código de barra</p><h2 id="unknown-barcode-title" className="mt-1 text-lg font-semibold">Asigna un código antes de ingresarlo</h2><p className="mt-1.5 text-xs leading-5 text-ink-muted">Selecciona el producto correspondiente. El gerente puede generar e imprimir un código interno y después continuar con el escaneo.</p>{unknownCode && <p className="mt-3 break-all rounded-lg bg-surface-soft px-3 py-2 font-mono text-[11px]">{unknownCode}</p>}
            {mode === "manual" && <div className="mt-3 flex flex-wrap gap-2"><input value={search} maxLength={100} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre o SKU" className="h-10 min-w-0 flex-[1_1_10rem] rounded-xl border border-line bg-surface px-3 text-base" /><button type="button" disabled={pending || search.trim().length < 2} onClick={findProduct} className="rounded-xl border border-line px-3 text-xs font-semibold text-brand disabled:opacity-50">Buscar</button></div>}
            {searchError && <p role="alert" className="mt-2 text-xs text-red">{searchError}</p>}
            <label className="mt-4 block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Producto</span><select value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)} className="h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-base outline-none focus:border-brand"><option value="">Seleccionar producto</option>{(searchResults ?? products).map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ""}</option>)}</select></label>
            {selectedProductId && <p className="mt-2 break-words text-xs text-ink-muted">
              {(searchResults ?? products).find(product => product.id === selectedProductId)?.name}
            </p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2"><button type="button" onClick={close} className="min-h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">{unknownCode ? "Descartar lectura" : "Cerrar"}</button><Link href={barcodeHref} aria-disabled={!selectedProductId} className={`inline-flex min-h-10 items-center rounded-xl px-4 text-xs font-semibold ${selectedProductId ? "bg-brand text-white hover:bg-brand-deep" : "pointer-events-none bg-surface-soft text-ink-muted"}`}>Crear código</Link></div>
          </div>
        </div>
  );
}
