"use server";

import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { consumeReservation, dispatchVersion, loadLotBalances, reserveLines, ReservationError, type LotBalance } from "@/lib/dispatch-lots";
import { revalidatePath } from "next/cache";
import { requireInvexAdmin, requireInvexBarcodeAccess, requireInvexCodeAdmin, requireInvexWarehouse } from "@/lib/guards";
import { finalInvoiceObjectKey, finalizeInvoiceObject, InvoiceFileValidationError } from "@/lib/r2";
import { validateDispatchSignature } from "@/lib/dispatch-signature";
import { lockPurchaseOrder } from "@/lib/purchase-order-lock";
import { purchaseOrderVersion } from "@/lib/purchase-order-version";
import { normalizeSupplierTaxId, validateInvoiceFields } from "@/lib/invoice-review";
import type { InvoiceFields } from "@/lib/invoice-extraction";
import { lockWarehouseOperation, operationId, operationReference } from "@/lib/warehouse-idempotency";
import { withActiveTenant } from "@/lib/tenant";
import { consumeRateLimit } from "@/lib/rate-limit";

type ActionResult = { ok: true; id?: string; code?: string } | { ok: false; error: string };
type ScanSource = "CAMERA" | "SCANNER";
type ScanContext = "RECEIVING" | "DISPATCH" | "LOOKUP";
type BarcodeScanResult =
  | { ok: true; product: { id: string; name: string; sku: string | null; unit: string; barcodeId: string; unitFactor: number; packageLabel: string } }
  | { ok: false; kind: "UNKNOWN" | "ERROR"; error: string };

const decimalPlaces = 3;
const milli = 10 ** decimalPlaces;
const MAX_QUANTITY = new Prisma.Decimal("99999999999.999");

function text(value: FormDataEntryValue | null, max = 200): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseMilli(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const input = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,3})?$/.test(input)) return null;
  const parsed = Number(input);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 99_999_999_999) return null;
  return Math.round(parsed * milli);
}

function decimalFromMilli(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value).div(milli);
}

function dateOnly(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed;
}

class WarehouseError extends Error {}

function requireOperationId(value: unknown): string {
  const id = operationId(value);
  if (!id) throw new WarehouseError("La operación no es válida. Actualiza la página e intenta de nuevo.");
  return id;
}

function actorLabel(user: { firstName: string | null; lastName: string | null; email: string }): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
}

async function activeActor(tx: Prisma.TransactionClient, session: { userId: string; companyId: string }) {
  const actor = await tx.user.findFirst({
    where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  if (!actor) throw new WarehouseError("El perfil dejó de estar activo. Inicia sesión otra vez.");
  return { id: actor.id, name: actorLabel(actor) };
}

function branchIdOrThrow(branchId: string | null): string {
  if (!branchId) throw new WarehouseError("Tu perfil no tiene una sucursal activa asignada.");
  return branchId;
}

async function lockProducts(tx: Prisma.TransactionClient, companyId: string, branchId: string, ids: string[]) {
  const uniqueIds = [...new Set(ids)].sort();
  if (uniqueIds.length === 0) return [];
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Product"
    WHERE "companyId" = ${companyId} AND "branchId" = ${branchId}
      AND "id" IN (${Prisma.join(uniqueIds)})
    ORDER BY "id" FOR UPDATE
  `;
  return tx.product.findMany({
    where: { companyId, branchId, id: { in: uniqueIds } },
    select: { id: true, name: true, sku: true, stock: true, trackStock: true, isActive: true, unit: true },
  });
}

async function assertAggregateMatches(
  tx: Prisma.TransactionClient,
  input: { companyId: string; branchId: string; productId: string; stock: Prisma.Decimal },
) {
  const total = await tx.invexInventoryLevel.aggregate({
    where: { companyId: input.companyId, branchId: input.branchId, productId: input.productId },
    _sum: { quantity: true },
  });
  const levelTotal = new Prisma.Decimal(total._sum.quantity ?? 0).toDecimalPlaces(3);
  if (!levelTotal.equals(input.stock.toDecimalPlaces(3))) {
    throw new WarehouseError("Las existencias por ubicación no coinciden con el inventario general de Invex. Solicita una conciliación antes de continuar.");
  }
}

async function resolveDefaultLocation(
  tx: Prisma.TransactionClient,
  companyId: string,
  branchId: string,
  requestedWarehouseId?: string,
) {
  const warehouse = requestedWarehouseId
    ? await tx.invexWarehouse.findFirst({
        where: { id: requestedWarehouseId, companyId, branchId, isActive: true },
        select: { id: true, name: true },
      })
    : await tx.invexWarehouse.findFirst({
        where: { companyId, branchId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true, name: true },
      }) ?? await (async () => {
        const inactiveDefault = await tx.invexWarehouse.findFirst({ where: { companyId, branchId, isDefault: true }, select: { id: true, name: true } });
        if (inactiveDefault) return tx.invexWarehouse.update({ where: { id: inactiveDefault.id }, data: { isActive: true }, select: { id: true, name: true } });
        return tx.invexWarehouse.upsert({
          where: { companyId_branchId_code: { companyId, branchId, code: "MAIN" } },
          create: { companyId, branchId, name: "Almacén principal", code: "MAIN", isDefault: true, isActive: true },
          update: { isDefault: true, isActive: true },
          select: { id: true, name: true },
        });
      })();
  if (!warehouse) throw new WarehouseError("No hay un almacén activo para esta sucursal.");
  const location = await tx.invexLocation.findFirst({
    where: { companyId, branchId, warehouseId: warehouse.id, isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true, code: true },
  }) ?? await (async () => {
    const inactiveDefault = await tx.invexLocation.findFirst({ where: { companyId, branchId, warehouseId: warehouse.id, isDefault: true }, select: { id: true, code: true } });
    if (inactiveDefault) return tx.invexLocation.update({ where: { id: inactiveDefault.id }, data: { isActive: true }, select: { id: true, code: true } });
    return tx.invexLocation.upsert({
      where: { warehouseId_code: { warehouseId: warehouse.id, code: "GENERAL" } },
      create: { companyId, branchId, warehouseId: warehouse.id, code: "GENERAL", description: "Ubicación general", isDefault: true, isActive: true },
      update: { isDefault: true, isActive: true },
      select: { id: true, code: true },
    });
  })();
  return { warehouse, location };
}

function friendlyError(error: unknown): string {
  if (error instanceof WarehouseError || error instanceof ReservationError || error instanceof InvoiceFileValidationError) return error.message;
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "unknown";
  console.error("Invex warehouse operation failed", { code: /^[A-Z0-9_]{1,32}$/.test(code) ? code : "unknown" });
  if (code === "P2002") return "El registro ya existe. Actualiza la página antes de volver a intentarlo.";
  return "No se pudo guardar el cambio. Revisa la conexión e intenta de nuevo.";
}

export async function createPurchaseOrder(formData: FormData): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  const existingOrderId = text(formData.get("existingOrderId"), 128);
  const orderVersion = text(formData.get("orderVersion"), 64);
  const operation = operationId(formData.get("operationId"));
  if (!operation) return { ok: false, error: "La operación no es válida. Actualiza la página e intenta de nuevo." };
  const supplierName = text(formData.get("supplierName"), 160);
  const supplierTaxId = normalizeSupplierTaxId(text(formData.get("supplierTaxId"), 32)) || null;
  const supplierTaxAddress = text(formData.get("supplierTaxAddress"), 300) || null;
  const orderDateText = text(formData.get("orderDate"), 10);
  const invoiceReference = text(formData.get("invoiceReference"), 100) || null;
  const controlNumber = text(formData.get("controlNumber"),100) || null;
  const invoiceDateText = text(formData.get("invoiceDate"),10);
  const invoiceDate = invoiceDateText ? new Date(invoiceDateText+"T00:00:00Z") : null;
  if (invoiceDateText && (!invoiceDate || Number.isNaN(invoiceDate.getTime()) || invoiceDate.toISOString().slice(0,10)!==invoiceDateText)) return {ok:false,error:"Fecha de factura no válida."};
  const descriptions = formData.getAll("invoiceDescription").map(v=>typeof v==="string"?v.trim().slice(0,500):"");
  const notes = text(formData.get("notes"), 2000) || null;
  const productIds = formData.getAll("productId").filter((value): value is string => typeof value === "string");
  const descriptionByProduct = new Map<string,string>();
  productIds.forEach((id,i)=>{const d=descriptions[i];if(d) descriptionByProduct.set(id,[descriptionByProduct.get(id),d].filter(Boolean).join(" · ").slice(0,500));});
  const quantityInputs = formData.getAll("quantity").filter((value): value is string => typeof value === "string");
  const orderDate = dateOnly(orderDateText);

  if (!supplierName) return { ok: false, error: "Indica el nombre del proveedor para el historial." };
  if (supplierTaxId && !/^[JVGEPC]-\d{7,9}-\d$/i.test(supplierTaxId)) return { ok: false, error: "Revisa el RIF del proveedor." };
  if (formData.get("invoiceProvided") === "1" && (!supplierTaxId || !supplierTaxAddress || !invoiceDate || !invoiceReference || !controlNumber)) {
    return { ok: false, error: "Completa el RIF, dirección fiscal, fecha, número de factura y número de control." };
  }
  if (!orderDate) return { ok: false, error: "Selecciona una fecha de compra válida." };
  if (productIds.length !== quantityInputs.length || productIds.length === 0 || productIds.length > 100) {
    return { ok: false, error: "Agrega entre 1 y 100 productos a la orden." };
  }
  if (formData.get("invoiceProvided") === "1" && (descriptions.length !== productIds.length || descriptions.some(d => !d))) {
    return { ok: false, error: "Completa la descripción de factura de cada producto." };
  }
  const lines = productIds.map((productId, index) => ({ productId: productId.trim(), quantityMilli: parseMilli(quantityInputs[index]) }));
  if (lines.some((line) => !line.productId || line.quantityMilli === null)) {
    return { ok: false, error: "Cada producto debe tener una cantidad válida mayor que cero." };
  }
  const combined = new Map<string, number>();
  for (const line of lines) {
    const total = (combined.get(line.productId) ?? 0) + line.quantityMilli!;
    if (!Number.isSafeInteger(total) || new Prisma.Decimal(total).div(milli).gt(MAX_QUANTITY)) {
      return { ok: false, error: "La cantidad total de un producto supera el límite permitido." };
    }
    combined.set(line.productId, total);
  }

  try {
    const id = await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      if (existingOrderId) {
        await lockPurchaseOrder(tx, session.companyId, branchId, existingOrderId);
        const scope = { companyId: session.companyId, branchId };
        const order = await tx.invexPurchaseOrder.findFirst({ where: { ...scope, id: existingOrderId, cancelledAt: null },
          select: { id: true, supplierName: true, supplierTaxId: true, supplierTaxAddress: true, orderDate: true,
            invoiceDate: true, invoiceReference: true, controlNumber: true, notes: true } });
        if (!order) throw new WarehouseError("La orden no está disponible.");
        const receipts = await tx.invexReceipt.count({ where: { ...scope, purchaseOrderId: existingOrderId } });
        if (receipts) throw new WarehouseError("Esta orden ya tiene recepciones. Conserva su historial y crea una nueva orden si corresponde.");
        const oldItems = await tx.invexPurchaseOrderItem.findMany({ where: { ...scope, purchaseOrderId: existingOrderId },
          select: { id: true, productId: true, quantityOrdered: true, invoiceDescription: true } });
        if (purchaseOrderVersion(order, oldItems) !== orderVersion) throw new WarehouseError("La orden cambió en otro puesto. Abre de nuevo el formulario.");
        const products = await lockProducts(tx, session.companyId, branchId, [...combined.keys()]);
        if (products.length !== combined.size || products.some(p => !p.isActive || !p.trackStock))
          throw new WarehouseError("Uno de los productos ya no está disponible.");
        await tx.invexPurchaseOrder.update({ where: { ...scope, id: existingOrderId }, data: {
          supplierName, supplierTaxId, supplierTaxAddress, orderDate, invoiceReference, controlNumber, invoiceDate, notes,
        } });
        await tx.invexPurchaseOrderItem.deleteMany({ where: { ...scope, purchaseOrderId: existingOrderId } });
        await tx.invexPurchaseOrderItem.createMany({ data: products.map(product => ({
          ...scope, purchaseOrderId: existingOrderId, productId: product.id, productName: product.name, sku: product.sku,
          invoiceDescription: descriptionByProduct.get(product.id) || null,
          quantityOrdered: decimalFromMilli(combined.get(product.id)!),
        })) });
        return existingOrderId;
      }
      const orderNumber = operationReference("OC", operation);
      await lockWarehouseOperation(tx, `${session.companyId}:${branchId}:${orderNumber}`);
      const previous = await tx.invexPurchaseOrder.findFirst({
        where: { companyId: session.companyId, branchId, orderNumber },
        select: { id: true, createdById: true, supplierName: true, supplierTaxId: true, supplierTaxAddress: true, orderDate: true, invoiceReference: true, controlNumber: true, invoiceDate: true, notes: true },
      });
      if (previous) {
        const previousItems = await tx.invexPurchaseOrderItem.findMany({
          where: { companyId: session.companyId, branchId, purchaseOrderId: previous.id },
          select: { productId: true, quantityOrdered: true, invoiceDescription: true },
        });
        const sameItems = previousItems.length === combined.size && previousItems.every((item) =>
          combined.has(item.productId) && (item.invoiceDescription ?? "") === (descriptionByProduct.get(item.productId) ?? "") && new Prisma.Decimal(item.quantityOrdered).equals(decimalFromMilli(combined.get(item.productId)!)));
        if (previous.createdById !== actor.id || previous.supplierName !== supplierName || previous.supplierTaxId !== supplierTaxId || previous.supplierTaxAddress !== supplierTaxAddress ||
          previous.orderDate.toISOString().slice(0, 10) !== orderDateText ||
          previous.invoiceReference !== invoiceReference || previous.controlNumber !== controlNumber || (previous.invoiceDate?.toISOString().slice(0,10) ?? "") !== invoiceDateText || previous.notes !== notes || !sameItems) {
          throw new WarehouseError("Este intento ya guardó una orden diferente. Revisa el historial antes de crear otra.");
        }
        return previous.id;
      }
      const products = await lockProducts(tx, session.companyId, branchId, [...combined.keys()]);
      if (products.length !== combined.size || products.some((product) => !product.isActive || !product.trackStock)) throw new WarehouseError("Uno de los productos no está activo o no pertenece a esta sucursal.");
      const order = await tx.invexPurchaseOrder.create({
        data: {
          companyId: session.companyId,
          branchId,
          orderNumber,
          supplierName,
          supplierTaxId,
          supplierTaxAddress,
          orderDate,
          invoiceReference,
          controlNumber,
          invoiceDate,
          notes,
          createdById: actor.id,
        },
        select: { id: true },
      });
      for (const product of products) {
        await tx.invexPurchaseOrderItem.create({
          data: {
            companyId: session.companyId,
            branchId,
            purchaseOrderId: order.id,
            productId: product.id,
            productName: product.name,
            invoiceDescription: descriptionByProduct.get(product.id) || null,
            sku: product.sku,
            quantityOrdered: decimalFromMilli(combined.get(product.id)!),
          },
        });
      }
      return order.id;
    });
    revalidatePath("/");
    revalidatePath("/ordenes");
    if (existingOrderId) revalidatePath(`/ordenes/${existingOrderId}`);
    revalidatePath("/reportes");
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function attachInvoiceToPurchaseOrder(
  purchaseOrderId: string,
  attachment: { objectKey: string; contentType: string; sizeBytes: number; invoiceFields: InvoiceFields },
): Promise<{ success: true } | { success: false; error: string }> {
  const session = await requireInvexAdmin();
  if (!attachment || typeof attachment.objectKey !== "string" || typeof attachment.contentType !== "string" ||
    !Number.isSafeInteger(attachment.sizeBytes) || attachment.sizeBytes <= 0 ||
    typeof purchaseOrderId !== "string" || !purchaseOrderId) {
    return { success: false, error: "La factura o la orden no son válidas." };
  }
  const { objectKey, contentType, sizeBytes } = attachment;
  const invoiceFields = validateInvoiceFields(attachment.invoiceFields);
  if (invoiceFields === null) return { success: false, error: "Completa los datos fiscales y las líneas de la factura." };
  try {
    const branchId = branchIdOrThrow(session.branchId);
    const input = { companyId: session.companyId, branchId, purchaseOrderId, objectKey, contentType, sizeBytes };
    const finalKey = finalInvoiceObjectKey(input);
    await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      await lockPurchaseOrder(tx, session.companyId, branchId, purchaseOrderId);
      const order = await tx.invexPurchaseOrder.findFirst({
        where: { id: purchaseOrderId, companyId: session.companyId, branchId, cancelledAt: null },
        select: { id: true },
      });
      if (!order) throw new WarehouseError("La orden de compra ya no está disponible en esta sucursal.");
      await lockWarehouseOperation(tx, `invoice:${finalKey}`);
      const previous = await tx.invexPurchaseOrderAttachment.findUnique({
        where: { objectKey: finalKey },
        select: { companyId: true, branchId: true, purchaseOrderId: true, contentType: true, sizeBytes: true, uploadedById: true },
      });
      if (previous) {
        if (previous.companyId !== session.companyId || previous.branchId !== branchId ||
          previous.purchaseOrderId !== purchaseOrderId || previous.contentType !== contentType ||
          previous.sizeBytes !== BigInt(sizeBytes) || previous.uploadedById !== actor.id) {
          throw new WarehouseError("Esta factura ya está vinculada con otros datos.");
        }
        return;
      }
      const finalized = await finalizeInvoiceObject(input);
      if (finalized.objectKey !== finalKey) throw new WarehouseError("No se pudo vincular la factura.");
      await tx.invexPurchaseOrderAttachment.create({
        data: {
          companyId: session.companyId, branchId, purchaseOrderId, objectKey: finalKey,
          contentType, sizeBytes: BigInt(sizeBytes), uploadedById: actor.id,
          invoiceFields,
        },
        select: { id: true },
      });
    });
    revalidatePath(`/ordenes/${purchaseOrderId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyError(error) };
  }
}

export async function createInternalBarcode(input: {
  operationId: string;
  productId: string;
  barcode?: string;
  packageLabel?: string;
  unitFactor?: string;
}): Promise<ActionResult> {
  const session = await requireInvexCodeAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  if (!input || typeof input.productId !== "string" ||
    (input.barcode !== undefined && typeof input.barcode !== "string") ||
    (input.packageLabel !== undefined && typeof input.packageLabel !== "string")) {
    return { ok: false, error: "El código y la equivalencia de unidades no son válidos." };
  }
  const operation = operationId(input.operationId);
  if (!operation) return { ok: false, error: "La operación no es válida. Actualiza la página e intenta de nuevo." };
  const source = input.barcode?.trim() ? "MANUFACTURER" as const : "INTERNAL" as const;
  const code = input.barcode?.trim() || `INVX${createHash("sha256").update(operation).digest("hex").slice(0, 16).toUpperCase()}`;
  const packageLabel = input.packageLabel?.trim().slice(0, 80) || "unidad";
  const unitFactor = parseMilli(input.unitFactor ?? "1");
  if (code.length < 3 || code.length > 128 || unitFactor === null) return { ok: false, error: "El código y la equivalencia de unidades no son válidos." };

  try {
    const barcodeId = await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      await lockWarehouseOperation(tx, `barcode-primary:${session.companyId}:${branchId}:${input.productId}`);
      const [product] = await lockProducts(tx, session.companyId, branchId, [input.productId]);
      if (!product || !product.isActive || !product.trackStock) throw new WarehouseError("El producto no existe o pertenece a otra sucursal.");
      const previous = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code },
        select: { id: true, productId: true, packageLabel: true, unitFactor: true, isActive: true, createdById: true, source: true },
      });
      if (previous) {
        if (previous.productId === product.id && previous.createdById === actor.id && previous.isActive && previous.source === source &&
          previous.packageLabel === packageLabel && new Prisma.Decimal(previous.unitFactor).equals(decimalFromMilli(unitFactor))) return previous.id;
        throw new WarehouseError("Ese código ya está asignado a un producto de esta sucursal.");
      }
      const isPrimary = !(await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, productId: product.id, isPrimary: true },
        select: { id: true },
      }));
      return (await tx.invexProductBarcode.create({
        data: {
          companyId: session.companyId,
          branchId,
          productId: product.id,
          barcode: code,
          symbology: "CODE128",
          source,
          packageLabel,
          unitFactor: decimalFromMilli(unitFactor),
          isPrimary,
          createdById: actor.id,
        },
        select: { id: true },
      })).id;
    });
    revalidatePath("/codigos");
    return { ok: true, id: barcodeId, code };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function recordBarcodeScan(input: {
  code: string;
  context: ScanContext;
  source: ScanSource;
}): Promise<BarcodeScanResult> {
  const session = input.context === "RECEIVING"
    ? await requireInvexAdmin()
    : input.context === "DISPATCH"
      ? await requireInvexWarehouse()
      : await requireInvexBarcodeAccess();
  const branchId = branchIdOrThrow(session.branchId);
  const code = input.code.trim().slice(0, 128);
  if (!code || !["RECEIVING", "DISPATCH", "LOOKUP"].includes(input.context) || !["CAMERA", "SCANNER"].includes(input.source)) {
    return { ok: false, kind: "ERROR", error: "El código escaneado no es válido." };
  }
  try {
    if (!(await consumeRateLimit("barcode-scan", `${session.companyId}:${session.userId}`, 240, 60_000))) {
      return { ok: false, kind: "ERROR", error: "Se alcanzó el límite de escaneos. Espera un momento e intenta de nuevo." };
    }
    return await withActiveTenant(session, async (tx) => {
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code },
        select: { id: true, productId: true, unitFactor: true, packageLabel: true, isActive: true },
      });
      const product = barcode?.isActive ? await tx.product.findFirst({
        where: { id: barcode.productId, companyId: session.companyId, branchId, isActive: true, trackStock: true },
        select: { id: true, name: true, sku: true, unit: true },
      }) : null;
      await tx.invexBarcodeScanEvent.create({
        data: {
          companyId: session.companyId,
          branchId,
          barcodeId: barcode?.isActive ? barcode.id : null,
          scannedCode: code,
          context: input.context,
          source: input.source,
          result: product ? "MATCHED" : barcode ? "INACTIVE" : "UNMATCHED",
          scannedById: session.userId,
        },
      });
      if (!barcode || !barcode.isActive || !product) return { ok: false, kind: "UNKNOWN", error: "Producto sin código de barra registrado." };
      return {
        ok: true,
        product: {
          ...product,
          barcodeId: barcode.id,
          unitFactor: Number(barcode.unitFactor),
          packageLabel: barcode.packageLabel,
        },
      };
    });
  } catch {
    return { ok: false, kind: "ERROR", error: "No se pudo consultar el código. Revisa la conexión e intenta otra vez." };
  }
}

export async function createReceipt(input: { purchaseOrderId: string; operationId: string; warehouseId?: string }): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    const id = await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      const reference = operationReference("EN", requireOperationId(input.operationId));
      await lockWarehouseOperation(tx, `${session.companyId}:${branchId}:${reference}`);
      await lockPurchaseOrder(tx, session.companyId, branchId, input.purchaseOrderId);
      const order = await tx.invexPurchaseOrder.findFirst({
        where: { id: input.purchaseOrderId, companyId: session.companyId, branchId, cancelledAt: null },
        select: { id: true },
      });
      if (!order) throw new WarehouseError("La orden de compra no está disponible en esta sucursal.");
      const previous = await tx.invexReceipt.findFirst({
        where: { companyId: session.companyId, branchId, reference },
        select: { id: true, createdById: true, purchaseOrderId: true, warehouseId: true },
      });
      if (previous) {
        if (previous.createdById !== actor.id || previous.purchaseOrderId !== input.purchaseOrderId ||
          (input.warehouseId && previous.warehouseId !== input.warehouseId)) {
          throw new WarehouseError("Este intento ya preparó otra recepción. Revisa el historial.");
        }
        return previous.id;
      }
      const { warehouse } = await resolveDefaultLocation(tx, session.companyId, branchId, input.warehouseId);
      const receipt = await tx.invexReceipt.create({
        data: {
          companyId: session.companyId,
          branchId,
          purchaseOrderId: order.id,
          warehouseId: warehouse.id,
          reference,
          createdById: actor.id,
        },
        select: { id: true },
      });
      return receipt.id;
    });
    revalidatePath("/recepciones");
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function addReceiptScan(input: {
  operationId: string;
  receiptId: string;
  code: string;
  packageCount: string;
  batchNumber?: string;
  expirationDate?: string;
}): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  const packageCountMilli = parseMilli(input.packageCount);
  const batchNumber = input.batchNumber?.trim().slice(0, 100) || null;
  const expirationDate = input.expirationDate ? dateOnly(input.expirationDate) : null;
  if (packageCountMilli === null || (input.expirationDate && !expirationDate)) return { ok: false, error: "Revisa la cantidad y la fecha de vencimiento." };
  try {
    const itemId = requireOperationId(input.operationId);
    const result = await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexReceipt"
        WHERE "id" = ${input.receiptId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const receipt = await tx.invexReceipt.findFirst({
        where: { id: input.receiptId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, purchaseOrderId: true, warehouseId: true },
      });
      if (!receipt) throw new WarehouseError("La recepción no existe o ya fue confirmada.");
      const code = input.code.trim().slice(0, 128);
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code, isActive: true },
        select: { id: true, productId: true, unitFactor: true },
      });
      const [product] = barcode ? await lockProducts(tx, session.companyId, branchId, [barcode.productId]) : [];
      if (!barcode || !product || !product.isActive || !product.trackStock) throw new WarehouseError("Producto sin código de barra registrado. Asigna un código antes de recibirlo.");
      const orderItem = await tx.invexPurchaseOrderItem.findFirst({
        where: { companyId: session.companyId, branchId, purchaseOrderId: receipt.purchaseOrderId, productId: product.id },
        select: { id: true },
      });
      if (!orderItem) throw new WarehouseError("El producto escaneado no está en la orden de compra asociada.");
      const location = await tx.invexLocation.findFirst({
        where: { companyId: session.companyId, branchId, warehouseId: receipt.warehouseId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      if (!location) throw new WarehouseError("La recepción no tiene una ubicación activa.");
      const baseQuantity = decimalFromMilli(packageCountMilli).mul(barcode.unitFactor).toDecimalPlaces(3);
      if (baseQuantity.lte(0) || baseQuantity.gt(MAX_QUANTITY)) throw new WarehouseError("La cantidad convertida queda fuera del rango permitido.");
      const previous = await tx.invexReceiptItem.findFirst({
        where: { id: itemId, companyId: session.companyId, branchId, receiptId: receipt.id },
        select: { productId: true, scannedCode: true, quantity: true, batchNumber: true, expirationDate: true },
      });
      if (previous) {
        if (previous.productId !== product.id || previous.scannedCode !== code ||
          !new Prisma.Decimal(previous.quantity).equals(baseQuantity) || previous.batchNumber !== batchNumber ||
          (previous.expirationDate?.toISOString().slice(0, 10) ?? null) !== (expirationDate?.toISOString().slice(0, 10) ?? null)) {
          throw new WarehouseError("Este intento ya agregó una línea diferente. Revisa la recepción.");
        }
        return { productId: product.id, quantity: Number(baseQuantity) };
      }
      const itemCount = await tx.invexReceiptItem.count({ where: { companyId: session.companyId, branchId, receiptId: receipt.id } });
      if (itemCount >= 200) throw new WarehouseError("Esta recepción llegó al límite de 200 lecturas. Confirma esta entrada y crea otra para continuar.");
      await tx.invexReceiptItem.create({
        data: {
          id: itemId,
          companyId: session.companyId,
          branchId,
          receiptId: receipt.id,
          purchaseOrderId: receipt.purchaseOrderId,
          purchaseOrderItemId: orderItem.id,
          productId: product.id,
          warehouseId: receipt.warehouseId,
          locationId: location.id,
          barcodeId: barcode.id,
          scannedCode: code,
          quantity: baseQuantity,
          batchNumber,
          expirationDate,
        },
      });
      return { productId: product.id, quantity: Number(baseQuantity) };
    });
    revalidatePath(`/recepciones/${input.receiptId}`);
    return { ok: true, id: result.productId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function confirmReceipt(receiptId: string): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexReceipt"
        WHERE "id" = ${receiptId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const receipt = await tx.invexReceipt.findFirst({
        where: { id: receiptId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true, purchaseOrderId: true },
      });
      if (!receipt) throw new WarehouseError("La recepción no existe o ya fue procesada.");
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexPurchaseOrderItem"
        WHERE "companyId" = ${session.companyId} AND "branchId" = ${branchId} AND "purchaseOrderId" = ${receipt.purchaseOrderId}
        ORDER BY "id" FOR UPDATE
      `;
      const items = await tx.invexReceiptItem.findMany({
        where: { companyId: session.companyId, branchId, receiptId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { purchaseOrderItemId: true, productId: true, warehouseId: true, locationId: true, quantity: true, batchNumber: true, expirationDate: true },
      });
      if (items.length === 0) throw new WarehouseError("Escanea al menos un producto antes de confirmar la entrada.");
      const orderItems = await tx.invexPurchaseOrderItem.findMany({
        where: { companyId: session.companyId, branchId, purchaseOrderId: receipt.purchaseOrderId },
        select: { id: true, productId: true, quantityOrdered: true },
      });
      const orderItemMap = new Map(orderItems.map((item) => [item.id, item]));
      const confirmedReceipts = await tx.invexReceipt.findMany({
        where: { companyId: session.companyId, branchId, purchaseOrderId: receipt.purchaseOrderId, status: "CONFIRMED" },
        select: { id: true },
      });
      const confirmedItems = confirmedReceipts.length ? await tx.invexReceiptItem.findMany({
        where: { companyId: session.companyId, branchId, purchaseOrderId: receipt.purchaseOrderId, receiptId: { in: confirmedReceipts.map((row) => row.id) } },
        select: { purchaseOrderItemId: true, quantity: true },
      }) : [];
      const receivedByOrderItem = new Map<string, Prisma.Decimal>();
      for (const item of confirmedItems) receivedByOrderItem.set(item.purchaseOrderItemId, (receivedByOrderItem.get(item.purchaseOrderItemId) ?? new Prisma.Decimal(0)).add(item.quantity));
      const currentByOrderItem = new Map<string, Prisma.Decimal>();
      for (const item of items) currentByOrderItem.set(item.purchaseOrderItemId, (currentByOrderItem.get(item.purchaseOrderItemId) ?? new Prisma.Decimal(0)).add(item.quantity));
      for (const [orderItemId, currentQuantity] of currentByOrderItem) {
        const orderItem = orderItemMap.get(orderItemId);
        if (!orderItem) throw new WarehouseError("Una línea de recepción ya no pertenece a la orden de compra.");
        const receivedBefore = receivedByOrderItem.get(orderItemId) ?? new Prisma.Decimal(0);
        if (receivedBefore.add(currentQuantity).gt(orderItem.quantityOrdered)) {
          const remaining = new Prisma.Decimal(orderItem.quantityOrdered).minus(receivedBefore).toFixed(3);
          throw new WarehouseError(`La recepción supera lo ordenado para uno de los productos. Quedan ${remaining} unidades por recibir.`);
        }
      }
      const products = await lockProducts(tx, session.companyId, branchId, items.map((item) => item.productId));
      if (products.length !== new Set(items.map((item) => item.productId)).size || products.some((product) => !product.trackStock || !product.isActive)) {
        throw new WarehouseError("Uno de los productos ya no participa en el control de existencias.");
      }
      const productMap = new Map(products.map((product) => [product.id, product]));
      const actor = await activeActor(tx, session);
      for (const product of products) await assertAggregateMatches(tx, { companyId: session.companyId, branchId, productId: product.id, stock: new Prisma.Decimal(product.stock) });

      const quantityByProduct = new Map<string, Prisma.Decimal>();
      for (const item of items) quantityByProduct.set(item.productId, (quantityByProduct.get(item.productId) ?? new Prisma.Decimal(0)).add(item.quantity));
      const lotGroups = new Map<string, { productId: string; warehouseId: string; locationId: string; lotKey: string; batchNumber: string | null; expirationDate: Date | null; quantity: Prisma.Decimal }>();
      for (const item of items) {
        const expirationPart = item.expirationDate?.toISOString().slice(0, 10) ?? "";
        const batchPart = item.batchNumber?.trim() ?? "";
        const lotKey = batchPart || expirationPart ? `LOT:${batchPart}:${expirationPart}`.slice(0, 160) : "DEFAULT";
        const key = JSON.stringify([item.productId, item.warehouseId, item.locationId, lotKey]);
        const existing = lotGroups.get(key);
        if (existing) existing.quantity = existing.quantity.add(item.quantity);
        else lotGroups.set(key, { productId: item.productId, warehouseId: item.warehouseId, locationId: item.locationId, lotKey, batchNumber: item.batchNumber, expirationDate: item.expirationDate, quantity: new Prisma.Decimal(item.quantity) });
      }
      for (const group of lotGroups.values()) {
        await tx.invexInventoryLevel.upsert({
          where: {
            companyId_branchId_productId_warehouseId_locationId_lotKey: {
              companyId: session.companyId,
              branchId,
              productId: group.productId,
              warehouseId: group.warehouseId,
              locationId: group.locationId,
              lotKey: group.lotKey,
            },
          },
          create: {
            companyId: session.companyId,
            branchId,
            productId: group.productId,
            warehouseId: group.warehouseId,
            locationId: group.locationId,
            lotKey: group.lotKey,
            batchNumber: group.batchNumber,
            expirationDate: group.expirationDate,
            quantity: group.quantity,
          },
          update: { quantity: { increment: group.quantity } },
        });
      }
      for (const [productId, quantity] of quantityByProduct) {
        const product = productMap.get(productId)!;
        const previous = new Prisma.Decimal(product.stock);
        const next = previous.add(quantity).toDecimalPlaces(3);
        await tx.product.update({ where: { id: productId }, data: { stock: { increment: quantity } } });
        await tx.stockMovement.create({
          data: {
            companyId: session.companyId,
            branchId,
            productId,
            productName: product.name,
            actorId: actor.id,
            actorName: actor.name,
            reason: "PURCHASE",
            sourceType: "invex_receipt",
            sourceId: receipt.id,
            quantityChange: quantity,
            stockBefore: previous,
            stockAfter: next,
          },
        });
      }
      const status = await tx.invexReceipt.updateMany({
        where: { id: receipt.id, companyId: session.companyId, branchId, status: "DRAFT" },
        data: { status: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() },
      });
      if (status.count !== 1) throw new WarehouseError("La recepción cambió durante la confirmación. Vuelve a intentarlo.");
    });
    revalidatePath("/");
    revalidatePath("/inventario");
    revalidatePath("/recepciones");
    revalidatePath(`/recepciones/${receiptId}`);
    revalidatePath("/reportes");
    return { ok: true, id: receiptId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function removeReceiptItem(receiptId: string, itemId: string): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexReceipt"
        WHERE "id" = ${receiptId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const receipt = await tx.invexReceipt.findFirst({ where: { id: receiptId, companyId: session.companyId, branchId, status: "DRAFT" }, select: { id: true } });
      if (!receipt) throw new WarehouseError("La recepción ya fue confirmada o no está disponible.");
      const deleted = await tx.invexReceiptItem.deleteMany({ where: { id: itemId, companyId: session.companyId, branchId, receiptId } });
      if (deleted.count !== 1) throw new WarehouseError("No encontramos esa línea de recepción.");
    });
    revalidatePath(`/recepciones/${receiptId}`);
    return { ok: true, id: itemId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function createDispatch(input: { operationId: string; warehouseId?: string; reason?: string }): Promise<ActionResult> {
  const session = await requireInvexWarehouse();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    const id = await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      const reference = operationReference("SA", requireOperationId(input.operationId));
      const reason = input.reason?.trim().slice(0, 200) || null;
      await lockWarehouseOperation(tx, `${session.companyId}:${branchId}:${reference}`);
      const previous = await tx.invexDispatch.findFirst({
        where: { companyId: session.companyId, branchId, reference },
        select: { id: true, createdById: true, warehouseId: true, reason: true },
      });
      if (previous) {
        if (previous.createdById !== actor.id || previous.reason !== reason ||
          (input.warehouseId && previous.warehouseId !== input.warehouseId)) {
          throw new WarehouseError("Este intento ya preparó otra salida. Revisa el historial.");
        }
        return previous.id;
      }
      const { warehouse } = await resolveDefaultLocation(tx, session.companyId, branchId, input.warehouseId);
      const dispatch = await tx.invexDispatch.create({
        data: {
          companyId: session.companyId,
          branchId,
          warehouseId: warehouse.id,
          reference,
          reason,
          createdById: actor.id,
        },
        select: { id: true },
      });
      return dispatch.id;
    });
    revalidatePath("/salidas");
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function getDispatchBalances(dispatchId: string, productId: string): Promise<
  { ok: true; levels: LotBalance[]; checkedAt: string } | { ok: false; error: string }
> {
  const session = await requireInvexWarehouse();
  const scope = { companyId: session.companyId, branchId: branchIdOrThrow(session.branchId) };
  try {
    const levels = await withActiveTenant(session, async tx => {
      const draft = await tx.invexDispatch.findFirst({ where: { ...scope, id: dispatchId, status: "DRAFT" }, select: { warehouseId: true } });
      if (!draft) throw new WarehouseError("Esta salida ya no está disponible.");
      return (await loadLotBalances(tx, scope, [productId])).filter(level => level.warehouseId === draft.warehouseId);
    });
    return { ok: true, levels, checkedAt: new Date().toISOString() };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function changeDispatchReservation(dispatchId: string, version: string, action: "reserve" | "release"): Promise<ActionResult> {
  const session = await requireInvexWarehouse();
  const scope = { companyId: session.companyId, branchId: branchIdOrThrow(session.branchId) };
  if (action !== "reserve" && action !== "release") return { ok: false, error: "Acción no válida." };
  try {
    await withActiveTenant(session, async tx => {
      await tx.$queryRaw`SELECT id FROM "InvexDispatch" WHERE id = ${dispatchId}
        AND "companyId" = ${scope.companyId} AND "branchId" = ${scope.branchId} FOR UPDATE`;
      const dispatch = await tx.invexDispatch.findFirst({
        where: { ...scope, id: dispatchId, status: "DRAFT" }, select: { id: true, warehouseId: true, reservedUntil: true },
      });
      if (!dispatch) throw new WarehouseError("Esta salida ya no está disponible.");
      const items = await tx.invexDispatchItem.findMany({
        where: { ...scope, dispatchId }, orderBy: [{createdAt:"asc"}, {id:"asc"}],
        select: {id:true, productId:true, locationId:true, warehouseId:true, quantity:true},
      });
      const lots = await tx.invexDispatchLot.findMany({ where: { ...scope, dispatchId } });
      if (!items.length || dispatchVersion(dispatch, items, lots) !== version) {
        throw new WarehouseError("El borrador cambió. Actualiza y verifica las líneas.");
      }
      const ids = [...new Set(items.map(item => item.productId))];
      const products = await lockProducts(tx, scope.companyId, scope.branchId, ids);
      if (action === "release") {
        await tx.invexDispatchLot.deleteMany({ where: { ...scope, dispatchId } });
        await tx.invexDispatch.update({ where: { ...scope, id: dispatchId }, data: { reservedUntil: null } });
      } else {
        if (products.length !== ids.length || products.some(p => !p.isActive || !p.trackStock)) {
          throw new WarehouseError("Revisa las líneas con productos inactivos.");
        }
        await reserveLines(tx, scope, dispatch, items, true);
      }
    });
    revalidatePath("/inventario");
    revalidatePath("/salidas");
    revalidatePath(`/salidas/${dispatchId}`);
    return {ok:true, id:dispatchId};
  } catch (error) { return {ok:false, error:friendlyError(error)}; }
}

export async function addDispatchScan(input: { operationId: string; dispatchId: string; code: string; packageCount: string; locationId?: string }): Promise<ActionResult> {
  const session = await requireInvexWarehouse();
  const branchId = branchIdOrThrow(session.branchId);
  const packageCountMilli = parseMilli(input.packageCount);
  if (packageCountMilli === null) return { ok: false, error: "Indica una cantidad válida mayor que cero." };
  try {
    const itemId = requireOperationId(input.operationId);
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexDispatch"
        WHERE "id" = ${input.dispatchId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const dispatch = await tx.invexDispatch.findFirst({
        where: { id: input.dispatchId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true, reservedUntil: true },
      });
      if (!dispatch) throw new WarehouseError("La salida no existe o ya fue confirmada.");
      const code = input.code.trim().slice(0, 128);
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code, isActive: true },
        select: { id: true, productId: true, unitFactor: true },
      });
      const [product] = barcode ? await lockProducts(tx, session.companyId, branchId, [barcode.productId]) : [];
      if (!barcode || !product || !product.isActive || !product.trackStock) throw new WarehouseError("Producto sin código de barra registrado. Asigna un código antes de preparar la salida.");
      const location = await tx.invexLocation.findFirst({
        where: {
          companyId: session.companyId,
          branchId,
          warehouseId: dispatch.warehouseId,
          isActive: true,
          ...(input.locationId ? { id: input.locationId } : {}),
        },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      if (!location) throw new WarehouseError("No hay una ubicación activa en el almacén elegido.");
      const quantity = decimalFromMilli(packageCountMilli).mul(barcode.unitFactor).toDecimalPlaces(3);
      if (quantity.lte(0) || quantity.gt(MAX_QUANTITY)) throw new WarehouseError("La cantidad convertida queda fuera del rango permitido.");
      const previous = await tx.invexDispatchItem.findFirst({
        where: { id: itemId, companyId: session.companyId, branchId, dispatchId: dispatch.id },
        select: { productId: true, scannedCode: true, quantity: true, locationId: true },
      });
      if (previous) {
        if (previous.productId !== product.id || previous.scannedCode !== code ||
          !new Prisma.Decimal(previous.quantity).equals(quantity) || previous.locationId !== location.id) {
          throw new WarehouseError("Este intento ya agregó una línea diferente. Revisa la salida.");
        }
        return;
      }
      const itemCount = await tx.invexDispatchItem.count({ where: { companyId: session.companyId, branchId, dispatchId: dispatch.id } });
      if (itemCount >= 200) throw new WarehouseError("Esta salida llegó al límite de 200 lecturas. Confirma esta salida y crea otra para continuar.");
      if (itemCount && !dispatch.reservedUntil) throw new WarehouseError("Reserva primero las líneas de este borrador.");
      const scope = { companyId: session.companyId, branchId };
      const line = await tx.invexDispatchItem.create({

        data: {
          id: itemId,
          companyId: session.companyId,
          branchId,
          dispatchId: dispatch.id,
          productId: product.id,
          warehouseId: dispatch.warehouseId,
          locationId: location.id,
          barcodeId: barcode.id,
          scannedCode: code,
          quantity,
          productName: product.name,
          productUnit: product.unit,
        },
      });
      await reserveLines(tx, scope, dispatch, [line], false);
    });
    revalidatePath("/inventario");
    revalidatePath("/salidas");
    revalidatePath(`/salidas/${input.dispatchId}`);
    return { ok: true, id: input.dispatchId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function confirmDispatch(dispatchId: string, input: { recipientName: string; signature: unknown; version: string }): Promise<ActionResult> {
  const session = await requireInvexWarehouse();
  const branchId = branchIdOrThrow(session.branchId);
  const recipientName = typeof input?.recipientName === "string" ? input.recipientName.trim() : "";
  const signature = validateDispatchSignature(input?.signature);
  if (recipientName.length < 2 || recipientName.length > 160 || !signature) {
    return { ok: false, error: "Indica el nombre de quien retira y recoge su firma antes de confirmar." };
  }
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexDispatch"
        WHERE "id" = ${dispatchId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const dispatch = await tx.invexDispatch.findFirst({
        where: { id: dispatchId, companyId: session.companyId, branchId },
        select: { id: true, warehouseId: true, reservedUntil: true, status: true, confirmedById: true, recipientName: true, signatureData: true },
      });
      if (!dispatch) throw new WarehouseError("La salida no existe o ya fue procesada.");
      if (dispatch.status === "CONFIRMED" && dispatch.confirmedById === session.userId &&
        dispatch.recipientName === recipientName && JSON.stringify(dispatch.signatureData) === JSON.stringify(signature)) return;
      if (dispatch.status !== "DRAFT") throw new WarehouseError("La salida ya fue procesada.");
      const items = await tx.invexDispatchItem.findMany({
        where: { companyId: session.companyId, branchId, dispatchId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, productId: true, warehouseId: true, locationId: true, quantity: true },
      });
      if (items.length === 0) throw new WarehouseError("Escanea al menos un producto antes de confirmar la salida.");
      const lots = await tx.invexDispatchLot.findMany({ where: { companyId: session.companyId, branchId, dispatchId } });
      if (input.version !== dispatchVersion(dispatch, items, lots)) {
        throw new WarehouseError("El borrador cambió en otro puesto. Actualiza y revisa los lotes antes de firmar.");
      }
      const products = await lockProducts(tx, session.companyId, branchId, items.map((item) => item.productId));
      if (products.length !== new Set(items.map((item) => item.productId)).size || products.some((product) => !product.trackStock || !product.isActive)) {
        throw new WarehouseError("Uno de los productos ya no participa en el control de existencias.");
      }
      const actor = await activeActor(tx, session);
      for (const product of products) await assertAggregateMatches(tx, { companyId: session.companyId, branchId, productId: product.id, stock: new Prisma.Decimal(product.stock) });
      const totalByProduct = new Map<string, Prisma.Decimal>();
      for (const item of items) {
        totalByProduct.set(item.productId, (totalByProduct.get(item.productId) ?? new Prisma.Decimal(0)).add(item.quantity));
      }
      const productMap = new Map(products.map((product) => [product.id, product]));
      await consumeReservation(tx, { companyId: session.companyId, branchId }, dispatch, items, lots);
      for (const [productId, quantity] of totalByProduct) {
        const product = productMap.get(productId)!;
        const before = new Prisma.Decimal(product.stock);
        const after = before.minus(quantity).toDecimalPlaces(3);
        const updated = await tx.product.updateMany({
          where: { id: productId, companyId: session.companyId, branchId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        if (updated.count !== 1) throw new WarehouseError(`La existencia de ${product.name} cambió. Actualiza la página y vuelve a intentar.`);
        await tx.stockMovement.create({
          data: {
            companyId: session.companyId,
            branchId,
            productId,
            productName: product.name,
            actorId: actor.id,
            actorName: actor.name,
            reason: "INTERNAL_USE",
            sourceType: "invex_dispatch",
            sourceId: dispatch.id,
            quantityChange: quantity.negated(),
            stockBefore: before,
            stockAfter: after,
          },
        });
      }
      // Freeze product labels with the signed record, even if the catalog changes later.
      for (const product of products) {
        await tx.invexDispatchItem.updateMany({
          where: { companyId: session.companyId, branchId, dispatchId: dispatch.id, productId: product.id },
          data: { productName: product.name, productUnit: product.unit },
        });
      }
      const status = await tx.invexDispatch.updateMany({
        where: { id: dispatch.id, companyId: session.companyId, branchId, status: "DRAFT" },
        data: { status: "CONFIRMED", reservedUntil: null, confirmedById: actor.id, confirmedByName: actor.name,
          confirmedAt: new Date(), recipientName, signatureData: signature },
      });
      if (status.count !== 1) throw new WarehouseError("La salida cambió durante la confirmación. Vuelve a intentarlo.");
    });
    revalidatePath("/");
    revalidatePath("/inventario");
    revalidatePath("/salidas");
    revalidatePath(`/salidas/${dispatchId}`);
    revalidatePath("/reportes");
    return { ok: true, id: dispatchId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function removeDispatchItem(dispatchId: string, itemId: string): Promise<ActionResult> {
  const session = await requireInvexWarehouse();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexDispatch"
        WHERE "id" = ${dispatchId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const dispatch = await tx.invexDispatch.findFirst({ where: { id: dispatchId, companyId: session.companyId, branchId, status: "DRAFT" }, select: { id: true } });
      if (!dispatch) throw new WarehouseError("La salida ya fue confirmada o no está disponible.");
      const deleted = await tx.invexDispatchItem.deleteMany({ where: { id: itemId, companyId: session.companyId, branchId, dispatchId } });
      if (deleted.count !== 1) throw new WarehouseError("No encontramos esa línea de salida.");
      if (!await tx.invexDispatchItem.count({ where: { companyId: session.companyId, branchId, dispatchId } })) {
        await tx.invexDispatch.update({ where: { id: dispatchId, companyId: session.companyId, branchId }, data: { reservedUntil: null } });
      }
    });
    revalidatePath("/inventario");
    revalidatePath("/salidas");
    revalidatePath(`/salidas/${dispatchId}`);
    return { ok: true, id: itemId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function createManualReceipt(input: {
  operationId: string; kind: "INITIAL" | "OTHER"; reason: string; warehouseId?: string;
}): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  if (!input || typeof input.reason !== "string" || !["INITIAL", "OTHER"].includes(input.kind) ||
    (input.warehouseId !== undefined && typeof input.warehouseId !== "string")) {
    return { ok: false, error: "Revisa el tipo de entrada y el motivo." };
  }
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 500) return { ok: false, error: "Describe el motivo con entre 5 y 500 caracteres." };
  try {
    const operation = requireOperationId(input.operationId);
    const id = await withActiveTenant(session, async (tx) => {
      const actor = await activeActor(tx, session);
      const reference = operationReference("MAN", operation);
      await lockWarehouseOperation(tx, `${session.companyId}:${branchId}:${reference}`);
      const previous = await tx.invexManualReceipt.findFirst({
        where: { companyId: session.companyId, branchId, reference },
        select: { id: true, createdById: true, kind: true, reason: true, warehouseId: true },
      });
      if (previous) {
        if (previous.createdById !== actor.id || previous.kind !== input.kind || previous.reason !== reason ||
          (input.warehouseId && previous.warehouseId !== input.warehouseId)) {
          throw new WarehouseError("Este intento ya creó una entrada diferente. Revisa el historial.");
        }
        return previous.id;
      }
      const { warehouse } = await resolveDefaultLocation(tx, session.companyId, branchId, input.warehouseId || undefined);
      return (await tx.invexManualReceipt.create({
        data: { companyId: session.companyId, branchId, warehouseId: warehouse.id, reference, kind: input.kind, reason, createdById: actor.id },
        select: { id: true },
      })).id;
    });
    revalidatePath("/entradas-sin-orden");
    return { ok: true, id };
  } catch (error) { return { ok: false, error: friendlyError(error) }; }
}

export async function addManualReceiptScan(input: {
  operationId: string; receiptId: string; code: string; packageCount: string; batchNumber?: string; expirationDate?: string;
}): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  if (!input || typeof input.code !== "string" || typeof input.receiptId !== "string" ||
    (input.batchNumber !== undefined && typeof input.batchNumber !== "string") ||
    (input.expirationDate !== undefined && typeof input.expirationDate !== "string")) {
    return { ok: false, error: "Revisa los datos del producto." };
  }
  const code = input.code.trim();
  const count = parseMilli(input.packageCount);
  const batchNumber = input.batchNumber?.trim() || null;
  const expirationDate = input.expirationDate ? dateOnly(input.expirationDate) : null;
  if (code.length < 3 || code.length > 128 || count === null || (batchNumber?.length ?? 0) > 100 ||
    (input.expirationDate && !expirationDate)) return { ok: false, error: "Revisa el código, cantidad, lote y vencimiento." };
  try {
    const itemId = requireOperationId(input.operationId);
    const productId = await withActiveTenant(session, async (tx) => {
      await activeActor(tx, session);
      await tx.$queryRaw`SELECT "id" FROM "InvexManualReceipt" WHERE "id" = ${input.receiptId}
        AND "companyId" = ${session.companyId} AND "branchId" = ${branchId} FOR UPDATE`;
      const receipt = await tx.invexManualReceipt.findFirst({
        where: { id: input.receiptId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true },
      });
      if (!receipt) throw new WarehouseError("La entrada no existe o ya fue confirmada.");
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code, isActive: true },
        select: { id: true, productId: true, unitFactor: true },
      });
      const [product] = barcode ? await lockProducts(tx, session.companyId, branchId, [barcode.productId]) : [];
      if (!barcode || !product || !product.isActive || !product.trackStock) throw new WarehouseError("Producto sin código de barra registrado. Asigna un código antes de ingresarlo.");
      const location = await tx.invexLocation.findFirst({
        where: { companyId: session.companyId, branchId, warehouseId: receipt.warehouseId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true },
      });
      if (!location) throw new WarehouseError("La entrada no tiene una ubicación activa.");
      const quantity = decimalFromMilli(count).mul(barcode.unitFactor).toDecimalPlaces(3);
      if (quantity.lte(0) || quantity.gt(MAX_QUANTITY)) throw new WarehouseError("La cantidad convertida queda fuera del rango permitido.");
      const previous = await tx.invexManualReceiptItem.findFirst({
        where: { id: itemId, companyId: session.companyId, branchId, receiptId: receipt.id },
        select: { productId: true, scannedCode: true, quantity: true, batchNumber: true, expirationDate: true },
      });
      if (previous) {
        if (previous.productId !== product.id || previous.scannedCode !== code || !previous.quantity.equals(quantity) ||
          previous.batchNumber !== batchNumber ||
          (previous.expirationDate?.toISOString().slice(0, 10) ?? null) !== (expirationDate?.toISOString().slice(0, 10) ?? null)) {
          throw new WarehouseError("Este intento ya agregó una línea diferente. Revisa la entrada.");
        }
        return product.id;
      }
      const countItems = await tx.invexManualReceiptItem.count({ where: { companyId: session.companyId, branchId, receiptId: receipt.id } });
      if (countItems >= 200) throw new WarehouseError("Esta entrada llegó al límite de 200 lecturas. Confírmala y crea otra.");
      await tx.invexManualReceiptItem.create({
        data: { id: itemId, companyId: session.companyId, branchId, receiptId: receipt.id, warehouseId: receipt.warehouseId,
          locationId: location.id, productId: product.id, barcodeId: barcode.id, scannedCode: code, quantity, batchNumber, expirationDate },
      });
      return product.id;
    });
    revalidatePath(`/entradas-sin-orden/${input.receiptId}`);
    return { ok: true, id: productId };
  } catch (error) { return { ok: false, error: friendlyError(error) }; }
}

export async function removeManualReceiptItem(receiptId: string, itemId: string): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "InvexManualReceipt" WHERE "id" = ${receiptId}
        AND "companyId" = ${session.companyId} AND "branchId" = ${branchId} FOR UPDATE`;
      const receipt = await tx.invexManualReceipt.findFirst({
        where: { id: receiptId, companyId: session.companyId, branchId, status: "DRAFT" }, select: { id: true },
      });
      if (!receipt) throw new WarehouseError("La entrada ya fue procesada.");
      await tx.invexManualReceiptItem.deleteMany({ where: { id: itemId, receiptId, companyId: session.companyId, branchId } });
    });
    revalidatePath(`/entradas-sin-orden/${receiptId}`);
    return { ok: true };
  } catch (error) { return { ok: false, error: friendlyError(error) }; }
}

export async function confirmManualReceipt(receiptId: string): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withActiveTenant(session, async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "InvexManualReceipt" WHERE "id" = ${receiptId}
        AND "companyId" = ${session.companyId} AND "branchId" = ${branchId} FOR UPDATE`;
      const receipt = await tx.invexManualReceipt.findFirst({
        where: { id: receiptId, companyId: session.companyId, branchId },
        select: { id: true, status: true, kind: true, warehouseId: true },
      });
      if (!receipt || receipt.status === "CANCELLED") throw new WarehouseError("La entrada no existe o fue cancelada.");
      if (receipt.status === "CONFIRMED") return;
      const actor = await activeActor(tx, session);
      const items = await tx.invexManualReceiptItem.findMany({
        where: { companyId: session.companyId, branchId, receiptId },
        select: { productId: true, barcodeId: true, warehouseId: true, locationId: true, quantity: true, batchNumber: true, expirationDate: true },
      });
      if (!items.length) throw new WarehouseError("Escanea al menos un producto antes de confirmar la entrada.");
      const products = await lockProducts(tx, session.companyId, branchId, items.map((item) => item.productId));
      if (products.length !== new Set(items.map((item) => item.productId)).size || products.some((product) => !product.isActive || !product.trackStock)) {
        throw new WarehouseError("Uno de los productos ya no está activo o no controla existencias.");
      }
      const [activeWarehouse, activeLocations, activeBarcodes] = await Promise.all([
        tx.invexWarehouse.findFirst({ where: { id: receipt.warehouseId, companyId: session.companyId, branchId, isActive: true }, select: { id: true } }),
        tx.invexLocation.findMany({ where: { id: { in: [...new Set(items.map((item) => item.locationId))] }, companyId: session.companyId, branchId, warehouseId: receipt.warehouseId, isActive: true }, select: { id: true } }),
        tx.invexProductBarcode.findMany({ where: { id: { in: [...new Set(items.map((item) => item.barcodeId))] }, companyId: session.companyId, branchId, isActive: true }, select: { id: true } }),
      ]);
      if (!activeWarehouse || activeLocations.length !== new Set(items.map((item) => item.locationId)).size ||
        activeBarcodes.length !== new Set(items.map((item) => item.barcodeId)).size) {
        throw new WarehouseError("El almacén, la ubicación o un código ya no está activo.");
      }
      for (const product of products) await assertAggregateMatches(tx, {
        companyId: session.companyId, branchId, productId: product.id, stock: new Prisma.Decimal(product.stock),
      });
      if (receipt.kind === "INITIAL") {
        if (products.some((product) => !new Prisma.Decimal(product.stock).isZero())) {
          throw new WarehouseError("El inventario inicial solo admite productos sin existencias ni movimientos previos.");
        }
        const history = await tx.stockMovement.findFirst({
          where: { companyId: session.companyId, branchId, productId: { in: products.map((product) => product.id) } },
          select: { id: true },
        });
        if (history) throw new WarehouseError("Uno de los productos ya tiene movimientos. Usa una entrada sin orden por otro motivo.");
      }
      const quantityByProduct = new Map<string, Prisma.Decimal>();
      const lotGroups = new Map<string, { productId: string; warehouseId: string; locationId: string; lotKey: string; batchNumber: string | null; expirationDate: Date | null; quantity: Prisma.Decimal }>();
      for (const item of items) {
        quantityByProduct.set(item.productId, (quantityByProduct.get(item.productId) ?? new Prisma.Decimal(0)).add(item.quantity));
        const expirationPart = item.expirationDate?.toISOString().slice(0, 10) ?? "";
        const batchPart = item.batchNumber?.trim() ?? "";
        const lotKey = batchPart || expirationPart ? `LOT:${batchPart}:${expirationPart}`.slice(0, 160) : "DEFAULT";
        const key = JSON.stringify([item.productId, item.warehouseId, item.locationId, lotKey]);
        const existing = lotGroups.get(key);
        if (existing) existing.quantity = existing.quantity.add(item.quantity);
        else lotGroups.set(key, { productId: item.productId, warehouseId: item.warehouseId, locationId: item.locationId, lotKey, batchNumber: item.batchNumber, expirationDate: item.expirationDate, quantity: new Prisma.Decimal(item.quantity) });
      }
      for (const product of products) {
        if (new Prisma.Decimal(product.stock).add(quantityByProduct.get(product.id) ?? 0).gt(MAX_QUANTITY)) {
          throw new WarehouseError("Las existencias resultantes superan el límite permitido.");
        }
      }
      for (const group of lotGroups.values()) {
        await tx.invexInventoryLevel.upsert({
          where: { companyId_branchId_productId_warehouseId_locationId_lotKey: {
            companyId: session.companyId, branchId, productId: group.productId, warehouseId: group.warehouseId, locationId: group.locationId, lotKey: group.lotKey,
          } },
          create: { companyId: session.companyId, branchId, ...group },
          update: { quantity: { increment: group.quantity } },
        });
      }
      for (const product of products) {
        const quantity = quantityByProduct.get(product.id)!;
        const previous = new Prisma.Decimal(product.stock);
        const next = previous.add(quantity).toDecimalPlaces(3);
        await tx.product.update({ where: { id: product.id }, data: { stock: { increment: quantity } } });
        await tx.stockMovement.create({ data: {
          companyId: session.companyId, branchId, productId: product.id, productName: product.name,
          actorId: actor.id, actorName: actor.name, reason: receipt.kind === "INITIAL" ? "INITIAL" : "MANUAL_RECEIPT",
          sourceType: "invex_manual_receipt", sourceId: receipt.id, quantityChange: quantity, stockBefore: previous, stockAfter: next,
        } });
      }
      const updated = await tx.invexManualReceipt.updateMany({
        where: { id: receipt.id, companyId: session.companyId, branchId, status: "DRAFT" },
        data: { status: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() },
      });
      if (updated.count !== 1) throw new WarehouseError("La entrada cambió durante la confirmación.");
    });
    for (const path of ["/", "/inventario", "/recepciones", "/reportes", "/entradas-sin-orden", `/entradas-sin-orden/${receiptId}`]) revalidatePath(path);
    return { ok: true, id: receiptId };
  } catch (error) { return { ok: false, error: friendlyError(error) }; }
}

export async function searchManualReceiptProducts(query: string): Promise<
  { ok: true; products: { id: string; name: string; sku: string | null; unit: string }[] } | { ok: false; error: string }
> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  if (typeof query !== "string" || query.trim().length < 2 || query.length > 100) {
    return { ok: false, error: "Escribe entre 2 y 100 caracteres." };
  }
  try {
    if (!(await consumeRateLimit("manual-product-search", `${session.companyId}:${session.userId}`, 90, 60_000))) {
      return { ok: false, error: "Espera un momento antes de buscar otra vez." };
    }
    const term = query.trim();
    const products = await withActiveTenant(session, (tx) => tx.product.findMany({
      where: { companyId: session.companyId, branchId, isActive: true, trackStock: true,
        OR: [{ name: { contains: term, mode: "insensitive" } }, { sku: { contains: term, mode: "insensitive" } }] },
      orderBy: { name: "asc" }, take: 50, select: { id: true, name: true, sku: true, unit: true },
    }));
    return { ok: true, products };
  } catch { return { ok: false, error: "No se pudo buscar el producto. Intenta de nuevo." }; }
}
