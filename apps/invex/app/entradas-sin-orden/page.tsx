import { documentStatusTone } from "@/lib/document-status";
import Link from "next/link";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CreateManualReceiptForm } from "@/components/create-manual-receipt-form";
import { PageNavigation } from "@/components/page-navigation";
import { requireInvexAdmin } from "@/lib/guards";
import { pageWindow } from "@/lib/pagination";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";
const date = (value: Date) => new Intl.DateTimeFormat("es-VE", { dateStyle: "medium", timeZone: "UTC" }).format(value);
function first(value: string | string[] | undefined) { return typeof value === "string" ? value : ""; }

export default async function ManualReceiptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireInvexAdmin();
  if (!session.branchId) return <AppShell session={session} active="/recepciones"><p>Tu perfil necesita una sucursal activa.</p></AppShell>;
  const branchId = session.branchId;
  const query = await searchParams;
  const code = first(query.codigo).trim();
  const productId = first(query.producto);
  const data = await withActiveTenant(session, async (tx) => {
    const scope = { companyId: session.companyId, branchId };
    const count = await tx.invexManualReceipt.count({ where: scope });
    const pagination = pageWindow(query.pagina, count, 25);
    const [warehouses, receipts, selected] = await Promise.all([
      tx.invexWarehouse.findMany({ where: { companyId: session.companyId, branchId, isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
      tx.invexManualReceipt.findMany({ where: scope, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: pagination.skip, take: pagination.take, select: { id: true, reference: true, kind: true, reason: true, status: true, createdAt: true, confirmedAt: true } }),
      code.length >= 3 && code.length <= 128 && productId.length <= 100 && productId
        ? (async () => {
            const barcode = await tx.invexProductBarcode.findFirst({ where: { companyId: session.companyId, branchId, productId, barcode: code, isActive: true }, select: { productId: true } });
            return barcode ? { product: await tx.product.findFirst({ where: { id: barcode.productId, companyId: session.companyId, branchId, isActive: true }, select: { name: true } }) } : null;
          })()
        : Promise.resolve(null),
    ]);
    return { warehouses, receipts, selected, pagination };
  });
  return <AppShell session={session} active="/recepciones">
    <Link href="/recepciones" className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-brand"><ArrowLeft className="size-3.5" />Entradas</Link>
    <h1 className="invex-page-title mt-4">Entradas sin orden</h1>
    <p className="mt-1 text-xs text-ink-muted">Registra inventario inicial u otros ingresos sin una orden de compra.</p>
    <div className="mt-5"><CreateManualReceiptForm warehouses={data.warehouses} initialCode={data.selected?.product?.name ? code : ""} productName={data.selected?.product?.name ?? ""} /></div>
    <section className="mt-6 overflow-hidden rounded-[22px] border border-line bg-surface">
      <div className="flex items-center gap-3 border-b border-line px-4 py-4 sm:px-5"><span className="grid size-9 place-items-center rounded-xl bg-brand/10 text-brand"><ClipboardList className="size-4" /></span><h2 className="text-sm font-semibold">Historial de entradas sin orden</h2></div>
      {!data.receipts.length ? <p className="px-5 py-8 text-xs text-ink-muted">Todavía no hay entradas sin orden.</p> : <div className="divide-y divide-line">{data.receipts.map((receipt) =>
        <Link key={receipt.id} href={`/entradas-sin-orden/${receipt.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-soft/50 sm:px-5">
          <div className="min-w-0"><p className="text-xs font-semibold">{receipt.kind === "INITIAL" ? "Inventario inicial" : "Otra entrada"} · {date(receipt.confirmedAt ?? receipt.createdAt)}</p><p className="mt-1 truncate text-[11px] text-ink-muted">{receipt.reason}</p></div>
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-medium ${documentStatusTone(receipt.status)}`}>{receipt.status === "CONFIRMED" ? "Confirmada" : receipt.status === "CANCELLED" ? "Cancelada" : "Borrador"}</span>
        </Link>)}</div>}
      <PageNavigation base="/entradas-sin-orden" params={{ codigo: code, producto: productId }} page={data.pagination.page} pages={data.pagination.pages} label="Páginas de entradas sin orden" />
    </section>
  </AppShell>;
}
