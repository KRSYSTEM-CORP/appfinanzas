import Link from "next/link";
import { ArrowLeft, PackageMinus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ConfirmDispatchButton } from "@/components/confirm-dispatch-button";
import { SignatureStrokes } from "@/components/dispatch-signature-pad";
import { dispatchNumberLabel, validateDispatchSignature } from "@/lib/dispatch-signature";
import { DispatchScanPanel } from "@/components/dispatch-scan-panel";
import { RemoveDraftLineButton } from "@/components/remove-draft-line-button";
import { requireInvexWarehouse } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Caracas" }).format(value);

export default async function DispatchDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ escanear?: string; intento?: string }> }) {
  const session = await requireInvexWarehouse();
  const { id } = await params;
  const { escanear, intento } = await searchParams;
  const data = await withActiveTenant(session, async (tx) => {
    const dispatch = await tx.invexDispatch.findFirst({
      where: { id, companyId: session.companyId, ...(session.branchId ? { branchId: session.branchId } : {}) },
      select: { id: true, branchId: true, warehouseId: true, sequenceNumber: true, reason: true, status: true, createdAt: true, confirmedAt: true, createdById: true, confirmedById: true, recipientName: true, confirmedByName: true, signatureData: true },
    });
    if (!dispatch) return null;
    const [warehouse, locations, items, creator] = await Promise.all([
      tx.invexWarehouse.findFirst({ where: { id: dispatch.warehouseId, companyId: session.companyId, branchId: dispatch.branchId }, select: { id: true, name: true } }),
      tx.invexLocation.findMany({ where: { companyId: session.companyId, branchId: dispatch.branchId, warehouseId: dispatch.warehouseId, isActive: true }, orderBy: [{ isDefault: "desc" }, { code: "asc" }], select: { id: true, code: true, description: true } }),
      tx.invexDispatchItem.findMany({ where: { companyId: session.companyId, branchId: dispatch.branchId, dispatchId: dispatch.id }, orderBy: { createdAt: "asc" }, select: { id: true, productId: true, locationId: true, barcodeId: true, scannedCode: true, quantity: true, productName: true, productUnit: true } }),
      dispatch.createdById ? tx.user.findFirst({ where: { id: dispatch.createdById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }) : Promise.resolve(null),
    ]);
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = productIds.length ? await tx.product.findMany({ where: { companyId: session.companyId, branchId: dispatch.branchId, id: { in: productIds } }, select: { id: true, name: true, unit: true } }) : [];
    const barcodeIds = [...new Set(items.map((item) => item.barcodeId))];
    const barcodes = barcodeIds.length ? await tx.invexProductBarcode.findMany({ where: { companyId: session.companyId, branchId: dispatch.branchId, id: { in: barcodeIds } }, select: { id: true, packageLabel: true, unitFactor: true } }) : [];
    const productMap = new Map(products.map((product) => [product.id, product]));
    const locationMap = new Map(locations.map((location) => [location.id, location]));
    const barcodeMap = new Map(barcodes.map((barcode) => [barcode.id, barcode]));
    return { ...dispatch, warehouse, creatorName: creator ? [creator.firstName, creator.lastName].filter(Boolean).join(" ") || creator.email : "Perfil archivado", locations: locations.map((location) => ({ id: location.id, code: location.code, name: location.description || location.code })), items: items.map((item) => ({ ...item, product: productMap.get(item.productId), location: locationMap.get(item.locationId), barcode: barcodeMap.get(item.barcodeId) })) };
  });
  if (!data) return <AppShell session={session} active="/salidas"><Link href="/salidas" className="text-xs text-brand">Volver a salidas</Link><h1 className="mt-4 text-xl font-semibold">No encontramos esta salida</h1></AppShell>;

  return (
    <AppShell session={session} active="/salidas">
      <Link href="/salidas" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" />Salidas</Link>
      <section className="mt-4 flex flex-col justify-between gap-4 rounded-[22px] border border-line bg-surface p-4 sm:flex-row sm:items-start sm:p-5"><div><p className="text-xs font-medium text-ink-muted">{data.warehouse?.name ?? "Almacén"}</p><h1 className="mt-1 text-[26px] font-semibold tracking-tight">{dispatchNumberLabel(data.sequenceNumber)}</h1><p className="mt-2 text-xs text-ink-muted">Creada {date(data.createdAt)}{data.status === "DRAFT" ? ` por ${data.creatorName}` : ""}{data.reason ? ` · ${data.reason}` : ""}</p><span className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-[10px] font-medium ${data.status === "CONFIRMED" ? "bg-green/10 text-green" : "bg-amber/10 text-amber"}`}>{data.status === "CONFIRMED" ? `Confirmada ${data.confirmedAt ? date(data.confirmedAt) : ""} · retiró ${data.recipientName ?? "Sin nombre registrado"}` : "Borrador"}</span></div>{data.status === "DRAFT" && data.items.length > 0 && <ConfirmDispatchButton dispatchId={data.id} />}</section>
      {data.status === "CONFIRMED" && <section className="mt-5 rounded-[22px] border border-line bg-surface p-5">
        <h2 className="text-sm font-semibold">Constancia de retiro</h2>
        <p className="mt-2 text-sm">Quien retiró · {data.recipientName ?? "Sin nombre registrado"}</p>
        <p className="mt-1 text-xs text-ink-muted">Registró la confirmación · {data.confirmedByName ?? "Sin nombre registrado"}</p>
        {validateDispatchSignature(data.signatureData) ? <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" role="img" aria-label="Firma de quien retiró" className="mt-3 h-36 w-full max-w-sm rounded-xl border border-line bg-white">
          <SignatureStrokes strokes={validateDispatchSignature(data.signatureData)!} />
        </svg> : <p className="mt-3 text-xs text-ink-muted">Sin firma registrada en este retiro anterior.</p>}
      </section>}
      {data.status === "DRAFT" && <section data-invex-camera-context className="mt-5"><DispatchScanPanel savedIds={data.items.map(item => item.id)} actor={session.userId} key={escanear === "1" ? intento ?? "camera" : "manual"} dispatchId={data.id} locations={data.locations} startWithCamera={escanear === "1"} /></section>}
      <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface"><div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><PackageMinus className="size-4" /></span><div><h2 className="text-sm font-semibold">Productos escaneados</h2><p className="mt-0.5 text-[10px] text-ink-muted">{data.items.length} lecturas · las existencias se descuentan al confirmar</p></div></div>{data.items.length === 0 ? <p className="px-5 py-8 text-xs text-ink-muted">Escanea el código de cada unidad o caja que va a salir.</p> : <div className="divide-y divide-line">{data.items.map((item) => <article key={item.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5"><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{item.productName ?? (data.status === "DRAFT" ? item.product?.name : null) ?? "Producto sin nombre registrado"}</p><p className="mt-1 font-mono text-[10px] text-ink-muted">{item.scannedCode}</p>{data.status === "DRAFT" && <p className="mt-1 text-[10px] text-ink-muted">{item.location?.code ?? "Ubicación"} · {item.barcode?.packageLabel ?? "unidad"}</p>}</div><p className="tabular shrink-0 text-sm font-semibold">{quantity(Number(item.quantity))} <span className="text-[10px] font-normal text-ink-muted">{item.productUnit ?? (data.status === "DRAFT" ? item.product?.unit : null) ?? ""}</span></p>{data.status === "DRAFT" && <RemoveDraftLineButton documentType="dispatch" documentId={data.id} itemId={item.id} />}</article>)}</div>}</section>
    </AppShell>
  );
}
