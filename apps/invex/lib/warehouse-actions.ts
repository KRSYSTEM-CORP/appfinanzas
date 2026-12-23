"use server";

import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { requireInvexAdmin, requireInvexSession } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";

type ActionResult = { ok: true; id?: string; code?: string } | { ok: false; error: string };
type ScanSource = "CAMERA" | "SCANNER";
type ScanContext = "RECEIVING" | "DISPATCH" | "LOOKUP";

const decimalPlaces = 3;
const milli = 10 ** decimalPlaces;
const MAX_INVOICE_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_INVOICE_PDF_BYTES = 16 * 1024 * 1024;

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

function reference(prefix: string): string {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `${prefix}-${day}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function actorLabel(user: { firstName: string | null; lastName: string | null; email: string }): string {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;
}

async function activeActor(tx: Prisma.TransactionClient, session: { userId: string; companyId: string }) {
  const actor = await tx.user.findFirst({
    where: { id: session.userId, companyId: session.companyId, status: "ACTIVE" },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  if (!actor) throw new Error("El perfil dejó de estar activo. Inicia sesión otra vez.");
  return { id: actor.id, name: actorLabel(actor) };
}

function branchIdOrThrow(branchId: string | null): string {
  if (!branchId) throw new Error("Tu perfil no tiene una sucursal activa asignada.");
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
    select: { id: true, name: true, stock: true, trackStock: true, unit: true },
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
    throw new Error("Las existencias por ubicación no coinciden con KR POS. Solicita una conciliación antes de continuar.");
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
      });
  if (!warehouse) throw new Error("No hay un almacén activo para esta sucursal.");
  const location = await tx.invexLocation.findFirst({
    where: { companyId, branchId, warehouseId: warehouse.id, isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true, code: true },
  });
  if (!location) throw new Error("El almacén elegido no tiene una ubicación activa.");
  return { warehouse, location };
}

function friendlyError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "No se pudo guardar el cambio. Vuelve a intentarlo.";
}

export async function createPurchaseOrder(formData: FormData): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  const supplierName = text(formData.get("supplierName"), 160);
  const orderDateText = text(formData.get("orderDate"), 10);
  const invoiceReference = text(formData.get("invoiceReference"), 100) || null;
  const notes = text(formData.get("notes"), 2000) || null;
  const productIds = formData.getAll("productId").filter((value): value is string => typeof value === "string");
  const quantityInputs = formData.getAll("quantity").filter((value): value is string => typeof value === "string");
  const orderDate = dateOnly(orderDateText);

  if (!supplierName) return { ok: false, error: "Indica el nombre del proveedor para el historial." };
  if (!orderDate) return { ok: false, error: "Selecciona una fecha de compra válida." };
  if (productIds.length !== quantityInputs.length || productIds.length === 0 || productIds.length > 100) {
    return { ok: false, error: "Agrega entre 1 y 100 productos a la orden." };
  }
  const lines = productIds.map((productId, index) => ({ productId: productId.trim(), quantityMilli: parseMilli(quantityInputs[index]) }));
  if (lines.some((line) => !line.productId || line.quantityMilli === null)) {
    return { ok: false, error: "Cada producto debe tener una cantidad válida mayor que cero." };
  }
  const combined = new Map<string, number>();
  for (const line of lines) combined.set(line.productId, (combined.get(line.productId) ?? 0) + line.quantityMilli!);

  try {
    const id = await withTenant(session.companyId, async (tx) => {
      const actor = await activeActor(tx, session);
      const products = await tx.product.findMany({
        where: { companyId: session.companyId, branchId, isActive: true, trackStock: true, id: { in: [...combined.keys()] } },
        select: { id: true, name: true, sku: true },
      });
      if (products.length !== combined.size) throw new Error("Uno de los productos no está activo o no pertenece a esta sucursal.");
      const order = await tx.invexPurchaseOrder.create({
        data: {
          companyId: session.companyId,
          branchId,
          orderNumber: reference("OC"),
          supplierName,
          orderDate,
          invoiceReference,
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
            sku: product.sku,
            quantityOrdered: decimalFromMilli(combined.get(product.id)!),
          },
        });
      }
      return order.id;
    });
    revalidatePath("/ordenes");
    revalidatePath("/reportes");
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function attachInvoiceToPurchaseOrder(
  purchaseOrderId: string,
  attachment: { objectKey: string; contentType: string; sizeBytes: number },
): Promise<{ success: true } | { success: false; error: string }> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  const { objectKey, contentType, sizeBytes } = attachment;
  const maxBytes = contentType === "application/pdf" ? MAX_INVOICE_PDF_BYTES : MAX_INVOICE_IMAGE_BYTES;
  if (!(contentType === "application/pdf" || ["image/jpeg", "image/webp"].includes(contentType))) {
    return { success: false, error: "El tipo de factura no es compatible." };
  }
  const prefix = `companies/${session.companyId}/branches/${branchId}/purchase-orders/${purchaseOrderId}/`;
  const keyTail = objectKey.startsWith(prefix) ? objectKey.slice(prefix.length) : "";
  if (!/^[a-f0-9-]{36}\.(?:jpg|webp|pdf)$/i.test(keyTail) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxBytes) {
    return { success: false, error: "La factura no coincide con la orden o supera el límite permitido." };
  }
  if ((contentType === "application/pdf" && !keyTail.endsWith(".pdf")) || (contentType === "image/webp" && !keyTail.endsWith(".webp")) || (contentType === "image/jpeg" && !keyTail.endsWith(".jpg"))) {
    return { success: false, error: "El tipo de factura no coincide con el archivo cargado." };
  }
  try {
    await withTenant(session.companyId, async (tx) => {
      const order = await tx.invexPurchaseOrder.findFirst({
        where: { id: purchaseOrderId, companyId: session.companyId, branchId },
        select: { id: true },
      });
      if (!order) throw new Error("La orden de compra ya no está disponible en esta sucursal.");
      await tx.invexPurchaseOrderAttachment.create({
        data: {
          companyId: session.companyId,
          branchId,
          purchaseOrderId,
          objectKey,
          contentType,
          sizeBytes: BigInt(sizeBytes),
          uploadedById: session.userId,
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
  productId: string;
  barcode?: string;
  packageLabel?: string;
  unitFactor?: string;
}): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  const code = (input.barcode?.trim() || `INVX${randomBytes(6).toString("hex").toUpperCase()}`).slice(0, 128);
  const packageLabel = input.packageLabel?.trim().slice(0, 80) || "unidad";
  const unitFactor = parseMilli(input.unitFactor ?? "1");
  if (code.length < 3 || unitFactor === null) return { ok: false, error: "El código y la equivalencia de unidades no son válidos." };

  try {
    const barcodeId = await withTenant(session.companyId, async (tx) => {
      const actor = await activeActor(tx, session);
      const product = await tx.product.findFirst({
        where: { id: input.productId, companyId: session.companyId, branchId, isActive: true },
        select: { id: true },
      });
      if (!product) throw new Error("El producto no existe o pertenece a otra sucursal.");
      if (await tx.invexProductBarcode.findFirst({ where: { companyId: session.companyId, branchId, barcode: code }, select: { id: true } })) {
        throw new Error("Ese código ya está asignado a un producto de esta sucursal.");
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
          source: "INTERNAL",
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
}): Promise<ActionResult & { product?: { id: string; name: string; sku: string | null; unit: string; barcodeId: string; unitFactor: number; packageLabel: string } }> {
  const session = await requireInvexSession();
  const branchId = branchIdOrThrow(session.branchId);
  const code = input.code.trim().slice(0, 128);
  if (!code || !["RECEIVING", "DISPATCH", "LOOKUP"].includes(input.context) || !["CAMERA", "SCANNER"].includes(input.source)) {
    return { ok: false, error: "El código escaneado no es válido." };
  }
  return withTenant(session.companyId, async (tx) => {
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
    if (!barcode || !barcode.isActive || !product) return { ok: false, error: "Producto sin código de barra registrado." };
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
}

export async function createReceipt(input: { purchaseOrderId: string; warehouseId?: string }): Promise<ActionResult> {
  const session = await requireInvexAdmin();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    const id = await withTenant(session.companyId, async (tx) => {
      const actor = await activeActor(tx, session);
      const order = await tx.invexPurchaseOrder.findFirst({
        where: { id: input.purchaseOrderId, companyId: session.companyId, branchId },
        select: { id: true },
      });
      if (!order) throw new Error("La orden de compra no existe en esta sucursal.");
      const { warehouse } = await resolveDefaultLocation(tx, session.companyId, branchId, input.warehouseId);
      const receipt = await tx.invexReceipt.create({
        data: {
          companyId: session.companyId,
          branchId,
          purchaseOrderId: order.id,
          warehouseId: warehouse.id,
          reference: reference("EN"),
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
    const result = await withTenant(session.companyId, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexReceipt"
        WHERE "id" = ${input.receiptId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const receipt = await tx.invexReceipt.findFirst({
        where: { id: input.receiptId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, purchaseOrderId: true, warehouseId: true },
      });
      if (!receipt) throw new Error("La recepción no existe o ya fue confirmada.");
      const code = input.code.trim().slice(0, 128);
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code, isActive: true },
        select: { id: true, productId: true, unitFactor: true },
      });
      const product = barcode ? await tx.product.findFirst({
        where: { id: barcode.productId, companyId: session.companyId, branchId, isActive: true, trackStock: true },
        select: { id: true },
      }) : null;
      if (!barcode || !product) throw new Error("Producto sin código de barra registrado. Asigna un código antes de recibirlo.");
      const orderItem = await tx.invexPurchaseOrderItem.findFirst({
        where: { companyId: session.companyId, branchId, purchaseOrderId: receipt.purchaseOrderId, productId: product.id },
        select: { id: true },
      });
      if (!orderItem) throw new Error("El producto escaneado no está en la orden de compra asociada.");
      const location = await tx.invexLocation.findFirst({
        where: { companyId: session.companyId, branchId, warehouseId: receipt.warehouseId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      if (!location) throw new Error("La recepción no tiene una ubicación activa.");
      const baseQuantity = decimalFromMilli(packageCountMilli).mul(barcode.unitFactor).toDecimalPlaces(3);
      if (baseQuantity.lte(0)) throw new Error("La cantidad convertida debe ser mayor que cero.");
      await tx.invexReceiptItem.create({
        data: {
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
    await withTenant(session.companyId, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexReceipt"
        WHERE "id" = ${receiptId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const receipt = await tx.invexReceipt.findFirst({
        where: { id: receiptId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true },
      });
      if (!receipt) throw new Error("La recepción no existe o ya fue procesada.");
      const items = await tx.invexReceiptItem.findMany({
        where: { companyId: session.companyId, branchId, receiptId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { productId: true, warehouseId: true, locationId: true, quantity: true, batchNumber: true, expirationDate: true },
      });
      if (items.length === 0) throw new Error("Escanea al menos un producto antes de confirmar la entrada.");
      const products = await lockProducts(tx, session.companyId, branchId, items.map((item) => item.productId));
      if (products.length !== new Set(items.map((item) => item.productId)).size || products.some((product) => !product.trackStock)) {
        throw new Error("Uno de los productos ya no participa en el control de existencias.");
      }
      const productMap = new Map(products.map((product) => [product.id, product]));
      const actor = await activeActor(tx, session);
      for (const product of products) await assertAggregateMatches(tx, { companyId: session.companyId, branchId, productId: product.id, stock: new Prisma.Decimal(product.stock) });

      const runningStock = new Map(products.map((product) => [product.id, new Prisma.Decimal(product.stock)]));
      for (const item of items) {
        const product = productMap.get(item.productId)!;
        const previous = runningStock.get(product.id)!;
        const next = previous.add(item.quantity).toDecimalPlaces(3);
        const expirationPart = item.expirationDate?.toISOString().slice(0, 10) ?? "";
        const batchPart = item.batchNumber?.trim() ?? "";
        const lotKey = batchPart || expirationPart ? `LOT:${batchPart}:${expirationPart}`.slice(0, 160) : "DEFAULT";
        await tx.invexInventoryLevel.upsert({
          where: {
            companyId_branchId_productId_warehouseId_locationId_lotKey: {
              companyId: session.companyId,
              branchId,
              productId: product.id,
              warehouseId: item.warehouseId,
              locationId: item.locationId,
              lotKey,
            },
          },
          create: {
            companyId: session.companyId,
            branchId,
            productId: product.id,
            warehouseId: item.warehouseId,
            locationId: item.locationId,
            lotKey,
            batchNumber: item.batchNumber,
            expirationDate: item.expirationDate,
            quantity: item.quantity,
          },
          update: { quantity: { increment: item.quantity } },
        });
        await tx.product.update({ where: { id: product.id }, data: { stock: { increment: item.quantity } } });
        await tx.stockMovement.create({
          data: {
            companyId: session.companyId,
            branchId,
            productId: product.id,
            productName: product.name,
            actorId: actor.id,
            actorName: actor.name,
            reason: "PURCHASE",
            sourceType: "invex_receipt",
            sourceId: receipt.id,
            quantityChange: item.quantity,
            stockBefore: previous,
            stockAfter: next,
          },
        });
        runningStock.set(product.id, next);
      }
      const status = await tx.invexReceipt.updateMany({
        where: { id: receipt.id, companyId: session.companyId, branchId, status: "DRAFT" },
        data: { status: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() },
      });
      if (status.count !== 1) throw new Error("La recepción cambió durante la confirmación. Vuelve a intentarlo.");
    });
    revalidatePath("/inventario");
    revalidatePath("/recepciones");
    revalidatePath(`/recepciones/${receiptId}`);
    revalidatePath("/reportes");
    return { ok: true, id: receiptId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function createDispatch(input: { warehouseId?: string; reason?: string }): Promise<ActionResult> {
  const session = await requireInvexSession();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    const id = await withTenant(session.companyId, async (tx) => {
      const actor = await activeActor(tx, session);
      const { warehouse } = await resolveDefaultLocation(tx, session.companyId, branchId, input.warehouseId);
      const dispatch = await tx.invexDispatch.create({
        data: {
          companyId: session.companyId,
          branchId,
          warehouseId: warehouse.id,
          reference: reference("SA"),
          reason: input.reason?.trim().slice(0, 200) || null,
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

export async function addDispatchScan(input: { dispatchId: string; code: string; packageCount: string; locationId?: string }): Promise<ActionResult> {
  const session = await requireInvexSession();
  const branchId = branchIdOrThrow(session.branchId);
  const packageCountMilli = parseMilli(input.packageCount);
  if (packageCountMilli === null) return { ok: false, error: "Indica una cantidad válida mayor que cero." };
  try {
    await withTenant(session.companyId, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexDispatch"
        WHERE "id" = ${input.dispatchId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const dispatch = await tx.invexDispatch.findFirst({
        where: { id: input.dispatchId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true },
      });
      if (!dispatch) throw new Error("La salida no existe o ya fue confirmada.");
      const code = input.code.trim().slice(0, 128);
      const barcode = await tx.invexProductBarcode.findFirst({
        where: { companyId: session.companyId, branchId, barcode: code, isActive: true },
        select: { id: true, productId: true, unitFactor: true },
      });
      const product = barcode ? await tx.product.findFirst({
        where: { id: barcode.productId, companyId: session.companyId, branchId, isActive: true, trackStock: true },
        select: { id: true },
      }) : null;
      if (!barcode || !product) throw new Error("Producto sin código de barra registrado. Asigna un código antes de preparar la salida.");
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
      if (!location) throw new Error("No hay una ubicación activa en el almacén elegido.");
      const quantity = decimalFromMilli(packageCountMilli).mul(barcode.unitFactor).toDecimalPlaces(3);
      const available = await tx.invexInventoryLevel.aggregate({
        where: { companyId: session.companyId, branchId, productId: product.id, warehouseId: dispatch.warehouseId, locationId: location.id },
        _sum: { quantity: true },
      });
      const alreadyDrafted = await tx.invexDispatchItem.aggregate({
        where: { companyId: session.companyId, branchId, dispatchId: dispatch.id, productId: product.id, locationId: location.id },
        _sum: { quantity: true },
      });
      const remaining = new Prisma.Decimal(available._sum.quantity ?? 0).minus(alreadyDrafted._sum.quantity ?? 0);
      if (remaining.lt(quantity)) throw new Error(`Saldo insuficiente en esta ubicación. Disponible: ${remaining.toFixed(3)}.`);
      await tx.invexDispatchItem.create({
        data: {
          companyId: session.companyId,
          branchId,
          dispatchId: dispatch.id,
          productId: product.id,
          warehouseId: dispatch.warehouseId,
          locationId: location.id,
          barcodeId: barcode.id,
          scannedCode: code,
          quantity,
        },
      });
    });
    revalidatePath(`/salidas/${input.dispatchId}`);
    return { ok: true, id: input.dispatchId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}

export async function confirmDispatch(dispatchId: string): Promise<ActionResult> {
  const session = await requireInvexSession();
  const branchId = branchIdOrThrow(session.branchId);
  try {
    await withTenant(session.companyId, async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "InvexDispatch"
        WHERE "id" = ${dispatchId} AND "companyId" = ${session.companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const dispatch = await tx.invexDispatch.findFirst({
        where: { id: dispatchId, companyId: session.companyId, branchId, status: "DRAFT" },
        select: { id: true, warehouseId: true },
      });
      if (!dispatch) throw new Error("La salida no existe o ya fue procesada.");
      const items = await tx.invexDispatchItem.findMany({
        where: { companyId: session.companyId, branchId, dispatchId },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { productId: true, warehouseId: true, locationId: true, quantity: true },
      });
      if (items.length === 0) throw new Error("Escanea al menos un producto antes de confirmar la salida.");
      const products = await lockProducts(tx, session.companyId, branchId, items.map((item) => item.productId));
      if (products.length !== new Set(items.map((item) => item.productId)).size || products.some((product) => !product.trackStock)) {
        throw new Error("Uno de los productos ya no participa en el control de existencias.");
      }
      const actor = await activeActor(tx, session);
      for (const product of products) await assertAggregateMatches(tx, { companyId: session.companyId, branchId, productId: product.id, stock: new Prisma.Decimal(product.stock) });
      const totalByProduct = new Map<string, Prisma.Decimal>();
      const totalByLocation = new Map<string, Prisma.Decimal>();
      for (const item of items) {
        totalByProduct.set(item.productId, (totalByProduct.get(item.productId) ?? new Prisma.Decimal(0)).add(item.quantity));
        const key = `${item.productId}:${item.locationId}`;
        totalByLocation.set(key, (totalByLocation.get(key) ?? new Prisma.Decimal(0)).add(item.quantity));
      }
      const productMap = new Map(products.map((product) => [product.id, product]));
      for (const [key, quantity] of totalByLocation) {
        const [productId, locationId] = key.split(":");
        const available = await tx.invexInventoryLevel.aggregate({
          where: { companyId: session.companyId, branchId, productId, warehouseId: dispatch.warehouseId, locationId },
          _sum: { quantity: true },
        });
        if (new Prisma.Decimal(available._sum.quantity ?? 0).lt(quantity)) throw new Error("El saldo cambió mientras se preparaba la salida. Actualiza el borrador y vuelve a escanear.");
      }

      const runningStock = new Map(products.map((product) => [product.id, new Prisma.Decimal(product.stock)]));
      for (const [productId, quantity] of totalByProduct) {
        const product = productMap.get(productId)!;
        const previous = runningStock.get(productId)!;
        if (previous.lt(quantity)) throw new Error(`Existencia insuficiente de ${product.name}.`);
        runningStock.set(productId, previous.minus(quantity).toDecimalPlaces(3));
      }
      for (const item of items) {
        let remaining = new Prisma.Decimal(item.quantity);
        const levels = await tx.invexInventoryLevel.findMany({
          where: { companyId: session.companyId, branchId, productId: item.productId, warehouseId: dispatch.warehouseId, locationId: item.locationId, quantity: { gt: 0 } },
          orderBy: [{ expirationDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
          select: { id: true, quantity: true },
        });
        for (const level of levels) {
          if (remaining.lte(0)) break;
          const available = new Prisma.Decimal(level.quantity);
          const take = available.lt(remaining) ? available : remaining;
          const updated = await tx.invexInventoryLevel.updateMany({
            where: { id: level.id, quantity: { gte: take } },
            data: { quantity: { decrement: take } },
          });
          if (updated.count !== 1) throw new Error("El saldo de almacén cambió durante la operación; vuelve a intentarlo.");
          remaining = remaining.minus(take);
        }
        if (remaining.gt(0)) throw new Error("No se pudo distribuir la salida entre los lotes disponibles.");
      }
      for (const [productId, quantity] of totalByProduct) {
        const product = productMap.get(productId)!;
        const before = new Prisma.Decimal(product.stock);
        const after = before.minus(quantity).toDecimalPlaces(3);
        const updated = await tx.product.updateMany({
          where: { id: productId, companyId: session.companyId, branchId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } },
        });
        if (updated.count !== 1) throw new Error(`La existencia de ${product.name} cambió. Actualiza la página y vuelve a intentar.`);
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
      const status = await tx.invexDispatch.updateMany({
        where: { id: dispatch.id, companyId: session.companyId, branchId, status: "DRAFT" },
        data: { status: "CONFIRMED", confirmedById: actor.id, confirmedAt: new Date() },
      });
      if (status.count !== 1) throw new Error("La salida cambió durante la confirmación. Vuelve a intentarlo.");
    });
    revalidatePath("/inventario");
    revalidatePath("/salidas");
    revalidatePath(`/salidas/${dispatchId}`);
    revalidatePath("/reportes");
    return { ok: true, id: dispatchId };
  } catch (error) {
    return { ok: false, error: friendlyError(error) };
  }
}
