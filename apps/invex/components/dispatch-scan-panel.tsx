"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { BarcodeCapture, type BarcodeScanSource } from "@/components/barcode-capture";
import { addDispatchScan, recordBarcodeScan } from "@/lib/warehouse-actions";

type ScannedProduct = { id: string; name: string; sku: string | null; unit: string; barcodeId: string; unitFactor: number; packageLabel: string };
type LocationOption = { id: string; name: string; code: string };

export function DispatchScanPanel({ dispatchId, locations, startWithCamera = false }: { dispatchId: string; locations: LocationOption[]; startWithCamera?: boolean }) {
  const router = useRouter();
  const operation = useRef<string | null>(null);
  const [scanned, setScanned] = useState<{ code: string; product: ScannedProduct } | null>(null);
  const [unknownCode, setUnknownCode] = useState("");
  const [packageCount, setPackageCount] = useState("1");
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [scanCycle, setScanCycle] = useState(0);
  const [pending, startTransition] = useTransition();

  function onScan(code: string, source: BarcodeScanSource) {
    setError("");
    setMessage("");
    startTransition(async () => {
      try {
        const result = await recordBarcodeScan({ code, source, context: "DISPATCH" });
        if (!result.ok) {
          if (result.kind === "UNKNOWN") {
            setScanned(null);
            setUnknownCode(code);
          } else setError(result.error);
          return;
        }
        setUnknownCode("");
        setPackageCount("1");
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
        const result = await addDispatchScan({ operationId: operation.current ??= crypto.randomUUID(), dispatchId, code: scanned.code, packageCount, locationId });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        operation.current = null;
        const total = Number(packageCount || 0) * scanned.product.unitFactor;
        setMessage(`${scanned.product.name}: ${new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(total)} ${scanned.product.unit} agregados a la salida.`);
        setScanned(null);
        if (startWithCamera) setScanCycle((cycle) => cycle + 1);
        router.refresh();
      } catch {
        setError("No se pudo guardar el producto. Revisa la conexión e intenta otra vez.");
      }
    });
  }

  return (
    <div className="space-y-3">
      <BarcodeCapture key={scanCycle} label="Escanea los productos que van a salir" startWithCamera={startWithCamera} cameraCloseLabel="Terminar escaneo" onScan={onScan} disabled={pending || Boolean(scanned) || Boolean(unknownCode)} />
      {message && <p role="status" className="rounded-xl border border-green/20 bg-green/5 px-3 py-2.5 text-xs text-green">{message}</p>}
      {error && !scanned && <p role="alert" className="rounded-xl border border-red/20 bg-red/5 px-3 py-2.5 text-xs text-red">{error}</p>}
      {scanned && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="dispatch-scan-title"><div className="w-full max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5"><p className="text-[10px] font-medium text-brand">Producto reconocido</p><h2 id="dispatch-scan-title" className="mt-1 text-lg font-semibold">{scanned.product.name}</h2><p className="mt-1 font-mono text-[11px] text-ink-muted">{scanned.code}</p><div className="mt-4 rounded-xl bg-surface-soft/70 px-3 py-2.5 text-xs text-ink-muted">Este código representa <strong className="text-ink">{scanned.product.unitFactor} {scanned.product.unit}</strong> por {scanned.product.packageLabel}.</div><div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Cantidad de {scanned.product.packageLabel}</span><input autoFocus type="number" min="0.001" step="0.001" inputMode="decimal" value={packageCount} onChange={(event) => setPackageCount(event.target.value)} className="h-11 w-full rounded-xl border border-line px-3 text-sm outline-none focus:border-brand" /></label><label className="block"><span className="mb-1.5 block text-[11px] font-medium text-ink-muted">Ubicación</span><select value={locationId} onChange={(event) => setLocationId(event.target.value)} className="h-11 w-full rounded-xl border border-line bg-surface px-3 text-xs outline-none focus:border-brand">{locations.map((location) => <option key={location.id} value={location.id}>{location.name} · {location.code}</option>)}</select></label></div>{error && <p role="alert" className="mt-3 text-xs text-red">{error}</p>}<div className="mt-5 flex justify-end gap-2"><button type="button" disabled={pending} onClick={() => { operation.current = null; setScanned(null); }} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Cancelar</button><button type="button" disabled={pending || !packageCount || !locationId} onClick={saveScan} className="h-10 rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-60">{pending ? "Agregando…" : "Agregar a la salida"}</button></div></div></div>}
      {unknownCode && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/60 p-4" role="dialog" aria-modal="true" aria-labelledby="unknown-dispatch-barcode-title"><div className="w-full max-w-md rounded-3xl border border-line bg-surface p-4 text-ink shadow-card sm:p-5"><p className="text-[10px] font-medium text-amber">Producto sin código de barra</p><h2 id="unknown-dispatch-barcode-title" className="mt-1 text-lg font-semibold">No se puede registrar la salida todavía</h2><p className="mt-1.5 text-xs leading-5 text-ink-muted">Un gerente debe asociar un código al producto antes de retirarlo del almacén.</p><p className="mt-3 break-all rounded-lg bg-surface-soft px-3 py-2 font-mono text-[11px]">{unknownCode}</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setUnknownCode("")} className="h-10 rounded-xl border border-line px-4 text-xs font-semibold hover:bg-surface-soft">Cerrar</button><Link href={`/codigos?codigo=${encodeURIComponent(unknownCode)}&returnTo=${encodeURIComponent(`/salidas/${dispatchId}`)}`} className="inline-flex h-10 items-center rounded-xl bg-brand px-4 text-xs font-semibold text-white hover:bg-brand-deep">Abrir códigos</Link></div></div></div>}
    </div>
  );
}
