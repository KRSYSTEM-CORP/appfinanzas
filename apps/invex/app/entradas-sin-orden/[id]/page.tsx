import Link from "next/link";
import { ArrowLeft, PackageCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ConfirmMovement } from "@/components/confirm-movement";
import { ReceiptScanPanel } from "@/components/receipt-scan-panel";
import { RemoveDraftLineButton } from "@/components/remove-draft-line-button";
import { requireInvexAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const quantity = (value: number) => new Intl.NumberFormat("es-VE", { maximumFractionDigits: 3 }).format(value);
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(value);
function label(user: { firstName: string | null; lastName: string | null; email: string } | null) {
  return user ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email : "Perfil archivado";
}

export default async function ManualReceiptDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireInvexAdmin();
  if (!session.branchId) return <AppShell session={session} active="/recepciones"><p>Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const { id } = await params;
  const rawCode = (await searchParams).codigo;
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  const data = await withActiveTenant(session, async (tx) => {
    const receipt = await tx.invexManualReceipt.findFirst({ where: { id, companyId: session.companyId, branchId } });
    if (!receipt) return null;
    const [warehouse, items, creator, confirmer, choices, selected] = await Promise.all([
      tx.invexWarehouse.findFirst({ where: { id: receipt.warehouseId, companyId: session.companyId, branchId }, select: { name: true } }),
      tx.invexManualReceiptItem.findMany({ where: { companyId: session.companyId, branchId, receiptId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: { product: { select: { name: true, unit: true } } } }),
      tx.user.findFirst({ where: { id: receipt.createdById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }),
      receipt.confirmedById ? tx.user.findFirst({ where: { id: receipt.confirmedById, companyId: session.companyId }, select: { firstName: true, lastName: true, email: true } }) : Promise.resolve(null),
      receipt.status === "DRAFT" ? tx.product.findMany({ where: { companyId: session.companyId, branchId, isActive: true, trackStock: true }, orderBy: { name: "asc" }, take: 50, select: { id: true, name: true, sku: true, unit: true } }) : Promise.resolve([]),
      code.length >= 3 && code.length <= 128 && receipt.status === "DRAFT" ? tx.invexProductBarcode.findFirst({ where: { companyId: session.companyId, branchId, barcode: code, isActive: true }, select: { productId: true } }) : Promise.resolve(null),
    ]);
    return { ...receipt, warehouse, items, creator: label(creator), confirmer: label(confirmer), choices, initialCode: selected ? code : "" };
  });
  if (!data) return <AppShell session={session} active="/recepciones"><Link href="/entradas-sin-orden" className="text-xs text-brand">Volver a entradas sin orden</Link><h1 className="mt-4 text-xl font-semibold">No encontramos esta entrada</h1></AppShell>;
  return <AppShell session={session} active="/recepciones">
    <Link href="/entradas-sin-orden" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" />Entradas sin orden</Link>
    <section className="mt-4 flex flex-col justify-between gap-4 rounded-[22px] border border-line bg-surface p-4 sm:flex-row sm:items-start sm:p-5">
      <div><p className="text-xs font-medium text-ink-muted">{data.kind === "INITIAL" ? "Inventario inicial" : "Otra entrada sin orden"}</p><h1 className="mt-1 break-all text-xl font-semibold tracking-tight">{data.reference}</h1>
        <p className="mt-2 text-xs text-ink-muted">{data.warehouse?.name ?? "Almacén"} · Creada {date(data.createdAt)} por {data.creator}</p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{data.reason}</p>
        <span className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-[10px] font-medium ${data.status === "CONFIRMED" ? "bg-green/10 text-green" : "bg-amber/10 text-amber"}`}>{data.status === "CONFIRMED" ? `Confirmada ${data.confirmedAt ? date(data.confirmedAt) : ""} · por ${data.confirmer}` : data.status === "CANCELLED" ? "Cancelada" : "Borrador"}</span>
      </div>
      {data.status === "DRAFT" && data.items.length > 0 && <ConfirmMovement kind="entrada sin orden" id={data.id} />}
    </section>
    {data.status === "DRAFT" && <section data-invex-camera-context className="mt-5"><ReceiptScanPanel savedIds={data.items.map(item => item.id)} actor={session.userId} receiptId={data.id} products={data.choices} mode="manual" initialCode={data.initialCode} /></section>}
    <section className="mt-5 overflow-hidden rounded-[22px] border border-line bg-surface">
      <div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><PackageCheck className="size-4" /></span><div><h2 className="text-sm font-semibold">Productos escaneados</h2><p className="mt-0.5 text-[10px] text-ink-muted">{data.items.length} lecturas · se suman al confirmar</p></div></div>
      {!data.items.length ? <p className="px-5 py-8 text-xs text-ink-muted">Escanea el código de barras de cada producto.</p> : <div className="divide-y divide-line">{data.items.map((item) =>
        <article key={item.id} className="flex items-center gap-3 px-4 py-3.5 sm:px-5"><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{item.product.name}</p><p className="mt-1 font-mono text-[10px] text-ink-muted">{item.scannedCode}</p>
          {(item.batchNumber || item.expirationDate) && <p className="mt-1 text-[10px] text-ink-muted">{item.batchNumber ? `Lote ${item.batchNumber}` : ""}{item.expirationDate ? ` · Vence ${date(item.expirationDate)}` : ""}</p>}</div>
          <p className="tabular shrink-0 text-sm font-semibold">{quantity(Number(item.quantity))} <span className="text-[10px] font-normal text-ink-muted">{item.product.unit}</span></p>
          {data.status === "DRAFT" && <RemoveDraftLineButton documentType="manual" documentId={data.id} itemId={item.id} />}
        </article>)}</div>}
    </section>
  </AppShell>;
}
