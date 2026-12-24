"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { BarcodeCapture, type BarcodeScanSource } from "@/components/barcode-capture";
import { addReceiptScan, recordBarcodeScan } from "@/lib/warehouse-actions";

type ProductChoice = { id: string; name: string; sku: string | null; unit: string };
type ScannedProduct = ProductChoice & { barcodeId: string; unitFactor: number; packageLabel: string };

export function ReceiptScanPanel({ receiptId, products }: { receiptId: string; products: ProductChoice[] }) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [scanned, setScanned] = useState<{ code: string; product: ScannedProduct } | null>(null);
  const [unknownCode, setUnknownCode] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [packageCount, setPackageCount] = useState("1");
  const [batchNumber, setBatchNumber] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function onScan(code: string, source: BarcodeScanSource) {
    setError("");
    setMessage("");
    startTransition(async () => {
      try {
        const result = await recordBarcodeScan({ code, source, context: "RECEIVING" });
        if (!result.ok) {
          if (result.kind === "UNKNOWN") {
            setScanned(null);
            setUnknownCode(code);
          } else setError(result.error);
          return;
        }
        setUnknownCode("");
        setPackageCount("1");
        setBatchNumber("");
        setExpirationDate("");
        setScanned({ code, product: result.product });
      } catch {
        setError("No se pudo consultar el código. Revisa la conexión e intenta otra vez.");
      }
    });
  }

  function saveScan() {
    if (!scanned) return;
    setError("");
    startTransition(async () => {
      try {
        const result = await addReceiptScan({ operationId: operation.current ??= crypto.randomUUID(), receiptId, code: scanned.code, packageCount, batchNumber, expirationDate });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        operation.current = null;
        const total = Number(packageCount || 0) * scanned.product.unitFactor;
        setMessage(`${scanned.product.name}: ${new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(total)} ${scanned.product.unit} agregados a la recepción.`);
        setScanned(null);
        router.refresh();
      } catch {
        setError("No se pudo guardar el producto. Revisa la conexión e intenta otra vez.");
      }
    });
  }

  const barcodeHref = unknownCode && selectedProductId
    ? `/codigos?producto=${encodeURIComponent(selectedProductId)}&codigo=${encodeURIComponent(unknownCode)}&returnTo=${encodeURIComponent(`/recepciones/${receiptId}`)}`
    : "#";

  return (
    <div className="space-y-3">
      <BarcodeCapture label="Escanea los productos que llegaron" onScan={onScan} disabled={pending || Boolean(scanned) || Boolean(unknownCode)} />
      {message && <p role="status" className="rounded-xl border border-green/20 bg-green/5 px-3 py-2.5 text-xs text-green">{message}</p>}
      {error && !scanned && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs text-red">{error}</p>}

      {scanned && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="receipt-scan-title">
          <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5">
            <p className="text-[10px] font-medium text-brand">Producto reconocido</p><h2 id="receipt-scan-title" className="mt-1 text-lg font-semibold">{scanned.product.name}</h2><p className="mt-1 font-mono text-[11px] text-ink-muted">{scanned.code}</p>
            <div className="mt-4 rounded-xl bg-surface-soft/70 px-3 py-2.5 text-xs text-ink-muted">Este código representa <strong className="text-ink">{scanned.product.unitFactor} {scanned.product.unit}</strong> por {scanned.product.packageLabel}.</div>
            <label className="mt-4 block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Cantidad de {scanned.product.packageLabel}</span><input autoFocus type="number" min="0.001" step="0.001" inputMode="decimal" value={packageCount} onChange={(event) => setPackageCount(event.target.value)} className="h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-brand" /></label>
            <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1.5 block text-[11px] text-ink-muted">Lote <span className="text-ink-muted/70">(opcional)</span></span><input value={batchNumber} onChange={(event) => setBatchNumber(event.target.value)} maxLength={100} className="h-10 w-full rounded-xl border border-line px-3 text-xs outline-none focus:border-brand" /></label><label className="block"><span className="mb-1.5 block text-[11px] text-ink-muted">Vencimiento <span className="text-ink-muted/70">(opcional)</span></span><input type="date" value={expirationDate} onChange={(event) => setExpirationDate(event.target.value)} className="h-10 w-full rounded-xl border border-line px-3 text-xs outline-none focus:border-brand" /></label></div>
            {error && <p role="alert" className="mt-3 text-xs text-red">{error}</p>}
            <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={pending} onClick={() => { operation.current = null; setScanned(null); }} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Cancelar</button><button type="button" disabled={pending || !packageCount} onClick={saveScan} className="h-10 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60">{pending ? "Agregando…" : "Agregar a la entrada"}</button></div>
          </div>
        </div>
      )}

      {unknownCode && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="unknown-barcode-title">
          <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5">
            <p className="text-[10px] font-medium text-amber">Producto sin código de barra</p><h2 id="unknown-barcode-title" className="mt-1 text-lg font-semibold">Asigna un código antes de ingresarlo</h2><p className="mt-1.5 text-xs leading-5 text-ink-muted">Selecciona el producto de la orden. El gerente puede generar e imprimir un código interno y después continuar con el escaneo.</p><p className="mt-3 break-all rounded-lg bg-surface-soft px-3 py-2 font-mono text-[11px]">{unknownCode}</p>
            <label className="mt-4 block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Producto de esta orden</span><select value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand"><option value="">Seleccionar producto</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ""}</option>)}</select></label>
            <div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => { setUnknownCode(""); setSelectedProductId(""); }} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Cerrar</button><Link href={barcodeHref} aria-disabled={!selectedProductId} className={`inline-flex h-10 items-center rounded-xl px-4 text-xs font-semibold ${selectedProductId ? "bg-brand text-white hover:bg-brand-deep" : "pointer-events-none bg-surface-soft text-ink-muted"}`}>Crear código</Link></div>
          </div>
        </div>
      )}
    </div>
  );
}
