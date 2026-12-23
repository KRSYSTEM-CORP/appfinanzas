"use server";

import { productLimitError } from "@/lib/plan-limits";
import { userErrorMessage } from "@/lib/user-error";
import { revalidatePath } from "next/cache";
import { requireManager, requireSectionAccess, requireSession, requireManagerOrPermission } from "@/lib/session";
import { withTenant } from "@/lib/tenant-db";
import { notifyLive, posChannel } from "@/lib/realtime";
import { getOrSetCache } from "@/lib/cache";
import { PRODUCTS_CACHE_TTL_SECONDS, productsCacheKey, invalidateProductsCache } from "@/lib/products-cache";
import { PRODUCT_LIST_LIMIT, type ListedProduct } from "@/lib/product-image";
import { ProductSchema, ProductUpdateRowSchema } from "@/lib/validations";
import type { ActionResult } from "@/lib/types";
import { Prisma, type TaxCategory } from "@prisma/client";
import { recordStockMovement, rebaseInvexLevels } from "@/lib/stock-movements";
import { addQty, formatQtyUnit, subQty, toQty, unitColumns, validateQty } from "@/lib/units";

// La lista tiene un TTL corto como red de seguridad, pero NO se confía en él: toda acción que cambie
// existencias (venta, anulación, nota de crédito, compra, ajuste, transferencia) invalida la caché con
// invalidateProductsCache (lib/products-cache.ts), para que «Nueva venta» muestre el inventario ya descontado.
// completeSale además revalida el stock real en la base antes de descontarlo, así que nunca hay sobreventa.

// The lists never carry the base64 photo (Product.imageDataUrl) — with up to
// PRODUCT_LIST_LIMIT products that would be tens of MB per page load, per
// cache entry and per offline snapshot. They return a `hasImage` flag instead,
// and the UI fetches each photo on demand from /api/products/[id]/image.
async function fetchProductList(
  companyId: string,
  where: Prisma.ProductWhereInput
): Promise<ListedProduct[]> {
  return withTenant(companyId, async (tx) => {
    const [products, withImage] = await Promise.all([
      tx.product.findMany({
        where,
        omit: { imageDataUrl: true },
        orderBy: { name: "asc" },
        take: PRODUCT_LIST_LIMIT,
      }),
      tx.product.findMany({
        where: { ...where, imageDataUrl: { not: null } },
        select: { id: true },
        orderBy: { name: "asc" },
        take: PRODUCT_LIST_LIMIT,
      }),
    ]);
    const hasImage = new Set(withImage.map((p) => p.id));
    return products.map((p) => ({ ...p, stock: toQty(p.stock), lowStockThreshold: toQty(p.lowStockThreshold), hasImage: hasImage.has(p.id) }));
  });
}

export async function listActiveProducts(): Promise<ListedProduct[]> {
  const { companyId, branchId } = await requireSession();
  return getOrSetCache(productsCacheKey("active", companyId, branchId), PRODUCTS_CACHE_TTL_SECONDS, () =>
    fetchProductList(companyId, { companyId, isActive: true, ...(branchId ? { branchId } : {}) })
  );
}

export async function listAllProducts(): Promise<ListedProduct[]> {
  const { companyId, branchId } = await requireSession();
  return getOrSetCache(productsCacheKey("all", companyId, branchId), PRODUCTS_CACHE_TTL_SECONDS, () =>
    fetchProductList(companyId, { companyId, ...(branchId ? { branchId } : {}) })
  );
}

/** Complete inventory totals for the current company/branch, independent of
 * the product-list size limit (PRODUCT_LIST_LIMIT) used by the interactive
 * catalog screens. */
export async function getInventoryOverview() {
  const { companyId, branchId } = await requireSectionAccess("inventory");
  return withTenant(companyId, async (tx) => {
    const [rows, categoryRows] = await Promise.all([
      tx.$queryRaw<{ total_count: bigint; active_count: bigint; low_stock_count: bigint; stock_total: unknown }[]>`
        SELECT COUNT(*)::bigint AS total_count,
               COUNT(*) FILTER (WHERE "isActive" = true)::bigint AS active_count,
               COUNT(*) FILTER (
                 WHERE "trackStock" = true AND "stock" <= "lowStockThreshold"
                   AND ("isActive" = true OR "stock" = 0)
               )::bigint AS low_stock_count,
               COALESCE(SUM("stock"), 0) AS stock_total
        FROM "Product"
        WHERE "companyId" = ${companyId}
          ${branchId ? Prisma.sql`AND "branchId" = ${branchId}` : Prisma.empty}
      `,
      tx.product.groupBy({
        by: ["category"],
        where: { companyId, ...(branchId ? { branchId } : {}) },
        _sum: { stock: true },
        _count: { _all: true },
        orderBy: { _sum: { stock: "desc" } },
      }),
    ]);
    const totals = rows[0];
    return {
      totalCount: Number(totals?.total_count ?? 0),
      activeCount: Number(totals?.active_count ?? 0),
      lowStockCount: Number(totals?.low_stock_count ?? 0),
      totalStock: toQty(totals?.stock_total ?? 0),
      categoryTotals: categoryRows.map((row) => ({
        category: row.category?.trim() || "Sin categoría",
        stock: toQty(row._sum.stock ?? 0),
        count: row._count._all,
      })),
    };
  });
}


export async function getProduct(id: string) {
  const { companyId, branchId } = await requireSession();
  return withTenant(companyId, (tx) =>
    tx.product.findFirst({ where: { id, companyId, ...(branchId ? { branchId } : {}) } })
  ).then((p) => (p ? { ...p, stock: toQty(p.stock), lowStockThreshold: toQty(p.lowStockThreshold) } : null));
}

export async function getProductStockMovements(id: string) {
  const { companyId, branchId } = await requireSectionAccess("inventory");
  return withTenant(companyId, async (tx) => {
    const product = await tx.product.findFirst({
      where: { id, companyId, ...(branchId ? { branchId } : {}) },
      select: { id: true, name: true, stock: true, unit: true, unitLabel: true, branch: { select: { name: true } } },
    });
    if (!product) return null;
    const movements = await tx.stockMovement.findMany({
      where: { companyId, productId: id, ...(branchId ? { branchId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return {
      product: { ...product, stock: toQty(product.stock) },
      movements: movements.map((m) => ({ ...m, quantityChange: toQty(m.quantityChange), stockBefore: toQty(m.stockBefore), stockAfter: toQty(m.stockAfter) })),
    };
  });
}

function readProductForm(formData: FormData) {
  return ProductSchema.safeParse({
    name: formData.get("name"),
    sku: formData.get("sku"),
    category: formData.get("category"),
    price: formData.get("price"),
    cost: formData.get("cost") || undefined,
    trackStock: formData.get("trackStock") ?? undefined,
    stock: formData.get("stock") || undefined,
    lowStockThreshold: formData.get("lowStockThreshold"),
    unit: formData.get("unit") || undefined,
    unitLabel: formData.get("unitLabel") || undefined,
    taxCategory: formData.get("taxCategory") || undefined,
    image: formData.get("image") || undefined,
    priceTiersEnabled: formData.get("priceTiersEnabled") ?? undefined,
    wholesalePrice: formData.get("wholesalePrice") || undefined,
    wholesaleMinQty: formData.get("wholesaleMinQty") || undefined,
    bulkPrice: formData.get("bulkPrice") || undefined,
    bulkMinQty: formData.get("bulkMinQty") || undefined,
  });
}

export async function listCategories(): Promise<string[]> {
  const { companyId, branchId } = await requireSession();
  const rows = await withTenant(companyId, (tx) =>
    tx.product.findMany({
      where: { companyId, ...(branchId ? { branchId } : {}), category: { not: null } },
      select: { category: true },
      distinct: ["category"],
      orderBy: { category: "asc" },
    })
  );
  return rows.map((r) => r.category).filter((c): c is string => !!c);
}

export async function createProduct(formData: FormData): Promise<ActionResult> {
  const session = await requireManager();
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return { success: false, error: 'Selecciona una sucursal antes de crear un producto — no se puede con "Todas las sucursales".' };
  }
  const branchId = session.branchId;
  const parsed = readProductForm(formData);

  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }

  const { price, cost, image, stock, trackStock, wholesalePrice, bulkPrice, ...rest } = parsed.data;
  const resolvedStock = trackStock ? (stock ?? 0) : 0;
  const limitMsg = await withTenant(companyId, (tx) => productLimitError(tx, companyId, session.plan));
  if (limitMsg) return { success: false, error: limitMsg };
  try {
    await withTenant(companyId, async (tx) => {
      const product = await tx.product.create({
        data: {
          ...rest,
          ...unitColumns(rest),
          priceCents: price,
          costCents: cost,
          imageDataUrl: image ?? null,
          companyId,
          branchId,
          trackStock,
          stock: resolvedStock,
          wholesalePriceCents: wholesalePrice,
          bulkPriceCents: bulkPrice,
          // Without stock tracking there's no zero-stock signal to gate on —
          // the product is simply always available.
          isActive: trackStock ? resolvedStock > 0 : true,
        },
      });
      if (resolvedStock > 0) await recordStockMovement(tx, {
        companyId, branchId, productId: product.id, productName: product.name, actorId, actorName,
        reason: "ADJUSTMENT", sourceType: "product", sourceId: product.id,
        quantityChange: resolvedStock, stockBefore: 0,
      });
    });
  } catch {
    return { success: false, error: "No se pudo crear el producto (¿SKU duplicado?)" };
  }

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}

export type QuickCreateProductResult =
  | { success: true; product: { id: string; name: string; costCents: number | null; taxCategory: TaxCategory; stock: number; unit: string; unitLabel: string | null } }
  | { success: false; error: string };

// Pared-down product creation for the "+ Crear producto nuevo" shortcut
// inside PurchaseForm — same product creation as createProduct above, just
// driven by a plain object instead of a full form (no image/price tiers to
// fill in mid-purchase) and returning the created row so the caller can
// select it immediately instead of reloading the page. Starts at 0 stock,
// inactive — createPurchase's own zero-stock-to-active bump activates it
// once this purchase's line actually lands stock on it.
export async function quickCreateProduct(input: {
  name: string;
  category?: string;
  price: number;
  cost?: number;
  taxCategory: TaxCategory;
}): Promise<QuickCreateProductResult> {
  const session = await requireManager();
  const { companyId } = session;
  if (!session.branchId) {
    return {
      success: false,
      error: 'Selecciona una sucursal antes de crear un producto — no se puede con "Todas las sucursales".',
    };
  }
  const branchId = session.branchId;
  const name = input.name.trim();
  if (!name) return { success: false, error: "El nombre es obligatorio" };
  if (!Number.isFinite(input.price) || input.price < 0) {
    return { success: false, error: "El precio no puede ser negativo" };
  }

  const limitMsg = await withTenant(companyId, (tx) => productLimitError(tx, companyId, session.plan));
  if (limitMsg) return { success: false, error: limitMsg };
  let product;
  try {
    product = await withTenant(companyId, (tx) =>
      tx.product.create({
        data: {
          name,
          category: input.category?.trim() || null,
          priceCents: Math.round(input.price),
          costCents: input.cost != null ? Math.round(input.cost) : null,
          taxCategory: input.taxCategory,
          companyId,
          branchId,
          trackStock: true,
          stock: 0,
          isActive: false,
        },
      })
    );
  } catch {
    return { success: false, error: "No se pudo crear el producto (¿SKU duplicado?)" };
  }

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return {
    success: true,
    product: { id: product.id, name: product.name, costCents: product.costCents, taxCategory: product.taxCategory, stock: toQty(product.stock), unit: product.unit, unitLabel: product.unitLabel },
  };
}

export async function updateProduct(id: string, formData: FormData): Promise<ActionResult> {
  const session = await requireManager();
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return { success: false, error: 'Selecciona una sucursal antes de editar un producto — no se puede con "Todas las sucursales".' };
  }
  const branchId = session.branchId;
  const parsed = readProductForm(formData);

  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }

  const { price, cost, image, stock, trackStock, wholesalePrice, bulkPrice, ...rest } = parsed.data;

  let stockAdd: number | null = null;
  if (formData.has("stockAdd")) {
    const n = Number(String(formData.get("stockAdd") || 0).replace(",", "."));
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) {
      return { success: false, error: "Las existencias a sumar deben ser un número de 0 a 1.000.000" };
    }
    stockAdd = n;
  }

  try {
    const result = await withTenant(companyId, async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Product"
        WHERE "id" = ${id} AND "companyId" = ${companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const existing = await tx.product.findFirst({ where: { id, companyId, branchId } });
      if (!existing) return null;

      // «Sumar existencias»: la edición solo suma al stock que haya en este momento
      // (leído con la fila bloqueada), nunca lo reemplaza por un número viejo.
      const existingStock = toQty(existing.stock);
      const resolvedStock = !trackStock
        ? existingStock
        : stockAdd != null
          ? addQty(existingStock, stockAdd)
          : (stock ?? 0);
      if (!existing.trackStock && trackStock) {
        await rebaseInvexLevels(tx, { companyId, branchId, productId: existing.id, stock: existingStock });
      }
      if (stockAdd != null) {
        const chk = validateQty(stockAdd, rest.unit, { allowZero: true });
        if (!chk.ok) throw new Error(chk.error);
      }
      // Stock is the source of truth for availability: reaching 0 always
      // deactivates, and manually entering stock for a previously
      // out-of-stock product reactivates it. An unrelated edit that leaves
      // stock untouched (and > 0) doesn't override a deliberate manual
      // deactivation. None of this applies once stock tracking is off — the
      // product just stays whatever isActive it already was.
      const isActive = !trackStock
        ? existing.isActive
        : resolvedStock === 0
          ? false
          : existingStock === 0
            ? true
            : existing.isActive;

      const result = await tx.product.updateMany({
        where: { id, companyId, branchId },
        data: {
          ...rest,
          ...unitColumns(rest),
          priceCents: price,
          costCents: cost,
          imageDataUrl: image ?? null,
          trackStock,
          stock: resolvedStock,
          wholesalePriceCents: wholesalePrice,
          bulkPriceCents: bulkPrice,
          isActive,
        },
      });
      if (resolvedStock !== existingStock) await recordStockMovement(tx, {
        companyId, branchId, productId: existing.id, productName: existing.name, actorId, actorName,
        reason: "ADJUSTMENT", sourceType: "product", sourceId: existing.id,
        quantityChange: subQty(resolvedStock, existingStock), stockBefore: existingStock,
      });
      return result;
    });
    if (!result || result.count === 0) {
      return { success: false, error: "Producto no encontrado" };
    }
  } catch {
    return { success: false, error: "No se pudo actualizar el producto (¿SKU duplicado?)" };
  }

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}

export async function setProductActive(id: string, isActive: boolean): Promise<ActionResult> {
  const { companyId, branchId } = await requireManager();
  await withTenant(companyId, (tx) =>
    tx.product.updateMany({ where: { id, companyId, ...(branchId ? { branchId } : {}) }, data: { isActive } })
  );
  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}

// Permanently removes a product. Past sales/quotes keep their own
// snapshotted name/price (SaleItem/QuoteItem.productId is onDelete: SetNull),
// so historical documents and reports are unaffected — only the catalog
// entry itself and its availability in POS/Presupuestos disappear.
export async function deleteProduct(id: string): Promise<ActionResult> {
  const { companyId, branchId } = await requireManager();
  const result = await withTenant(companyId, (tx) =>
    tx.product.deleteMany({ where: { id, companyId, ...(branchId ? { branchId } : {}) } })
  );
  if (result.count === 0) {
    return { success: false, error: "Producto no encontrado" };
  }
  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  revalidatePath("/quotes");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}

export type BulkImportRow = {
  name: unknown;
  sku?: unknown;
  category?: unknown;
  price: unknown;
  cost?: unknown;
  trackStock?: unknown;
  stock?: unknown;
  lowStockThreshold?: unknown;
  /** Nombre o abreviatura de la unidad (litro, ml, kg, pza...). Vacío = «unidad». */
  unit?: unknown;
  /** Solo para unit = «otra». */
  unitLabel?: unknown;
  taxCategory?: unknown;
  priceTiersEnabled?: unknown;
  wholesalePrice?: unknown;
  wholesaleMinQty?: unknown;
  bulkPrice?: unknown;
  bulkMinQty?: unknown;
};

export type BulkImportResult = {
  created: number;
  updated: number;
  failed: { row: number; error: string }[];
};

// Rows arrive already parsed from an Excel file on the client — never trust
// them: run every row through the exact same ProductSchema used by the manual
// product form. A product whose SKU already exists in this company gets its
// stock/price/etc. reconciled (updated) instead of creating a duplicate.
export async function bulkImportProducts(rows: BulkImportRow[]): Promise<BulkImportResult> {
  const session = await requireManager();
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return {
      created: 0,
      updated: 0,
      failed: [{ row: 0, error: 'Selecciona una sucursal antes de importar — no se puede con "Todas las sucursales".' }],
    };
  }
  const branchId = session.branchId;
  let created = 0;
  let updated = 0;
  const failed: { row: number; error: string }[] = [];

  const seenSkus = new Map<string, number>();
  await withTenant(companyId, async (tx) => {
    for (let i = 0; i < rows.length; i++) {
      const parsed = ProductSchema.safeParse(rows[i]);
      if (!parsed.success) {
        failed.push({ row: i + 1, error: parsed.error.issues[0]?.message ?? "Datos inválidos" });
        continue;
      }
      const skuKey = parsed.data.sku ? parsed.data.sku.toLowerCase() : null;
      if (skuKey) {
        const first = seenSkus.get(skuKey);
        if (first != null) {
          failed.push({ row: i + 1, error: `SKU repetido en el archivo (ya aparece en la fila ${first})` });
          continue;
        }
        seenSkus.set(skuKey, i + 1);
      }
      const rawRow = (rows[i] ?? {}) as Record<string, unknown>;
      const has = (k: string) => rawRow[k] !== undefined && rawRow[k] !== null && rawRow[k] !== "";

      const { price, cost, stock, trackStock, wholesalePrice, bulkPrice, image: _ignored, ...rest } = parsed.data;
      void _ignored;
      const resolvedStock = trackStock ? (stock ?? 0) : 0;
      const isActive = trackStock ? resolvedStock > 0 : true;
      const priceFields = {
        priceCents: price,
        costCents: cost,
        trackStock,
        stock: resolvedStock,
        wholesalePriceCents: wholesalePrice,
        bulkPriceCents: bulkPrice,
        isActive,
      };

      await tx.$executeRawUnsafe(`SAVEPOINT import_row`);
      try {
        if (rest.sku) {
          // Lock an existing SKU before reading its stock snapshot so a
          // concurrent sale/receipt cannot be overwritten by this import.
          await tx.$queryRaw`
            SELECT "id" FROM "Product"
            WHERE "companyId" = ${companyId} AND "branchId" = ${branchId} AND "sku" = ${rest.sku}
            FOR UPDATE
          `;
        }
        let existing = rest.sku
          ? await tx.product.findUnique({ where: { branchId_sku: { branchId, sku: rest.sku } } })
          : await tx.product.findFirst({ where: { companyId, branchId, sku: null, name: { equals: rest.name, mode: "insensitive" } } });

        if (existing) {
          // The no-SKU path resolves by name first, so lock and reload its
          // actual row before computing stock deltas or rebasing Invex levels.
          await tx.$queryRaw`
            SELECT "id" FROM "Product"
            WHERE "id" = ${existing.id} AND "companyId" = ${companyId} AND "branchId" = ${branchId}
            FOR UPDATE
          `;
          existing = await tx.product.findFirst({ where: { id: existing.id, companyId, branchId } });
          if (!existing) throw new Error("El producto ya no existe en esta sucursal");
          // Al re-importar solo se tocan las columnas que vienen en el archivo; el resto del producto se conserva.
          const touchStock = has("stock") || has("trackStock");
          const existingStock = toQty(existing.stock);
          const nextStock = touchStock ? resolvedStock : existingStock;
          const data: Prisma.ProductUncheckedUpdateInput = {
            name: rest.name,
            priceCents: price,
            ...(has("category") ? { category: rest.category } : {}),
            ...(has("cost") ? { costCents: cost } : {}),
            ...(has("trackStock") ? { trackStock } : {}),
            ...(touchStock ? { stock: nextStock, isActive: (has("trackStock") ? trackStock : existing.trackStock) ? nextStock > 0 : true } : {}),
            ...(has("lowStockThreshold") ? { lowStockThreshold: rest.lowStockThreshold } : {}),
            ...(has("unit") ? unitColumns(rest) : {}),
            ...(has("taxCategory") ? { taxCategory: rest.taxCategory } : {}),
            ...(has("priceTiersEnabled") ? { priceTiersEnabled: rest.priceTiersEnabled } : {}),
            ...(has("wholesalePrice") ? { wholesalePriceCents: wholesalePrice } : {}),
            ...(has("wholesaleMinQty") ? { wholesaleMinQty: rest.wholesaleMinQty } : {}),
            ...(has("bulkPrice") ? { bulkPriceCents: bulkPrice } : {}),
            ...(has("bulkMinQty") ? { bulkMinQty: rest.bulkMinQty } : {}),
          };
          if (!existing.trackStock && has("trackStock") && trackStock) {
            await rebaseInvexLevels(tx, { companyId, branchId, productId: existing.id, stock: existingStock });
          }
          await tx.product.update({ where: { id: existing.id }, data });
          if (nextStock !== existingStock) await recordStockMovement(tx, {
            companyId, branchId, productId: existing.id, productName: existing.name, actorId, actorName,
            reason: "IMPORT", sourceType: "product_import", sourceId: existing.id,
            quantityChange: subQty(nextStock, existingStock), stockBefore: existingStock,
          });
          updated++;
        } else {
          const limitMsg = await productLimitError(tx, companyId, session.plan);
          if (limitMsg) {
            failed.push({ row: i + 1, error: limitMsg });
            continue;
          }
          const createdProduct = await tx.product.create({
            data: { ...rest, ...unitColumns(rest), ...priceFields, companyId, branchId },
          });
          if (resolvedStock > 0) await recordStockMovement(tx, {
            companyId, branchId, productId: createdProduct.id, productName: createdProduct.name, actorId, actorName,
            reason: "IMPORT", sourceType: "product_import", sourceId: createdProduct.id,
            quantityChange: resolvedStock, stockBefore: 0,
          });
          created++;
        }
        await tx.$executeRawUnsafe(`RELEASE SAVEPOINT import_row`);
      } catch (err) {
        await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT import_row`);
        const code = (err as { code?: string } | null)?.code;
        failed.push({ row: i + 1, error: code === "P2002" ? "SKU duplicado" : "No se pudo guardar la fila" });
      }
    }
  });

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { created, updated, failed };
}

export type BulkUpdateRow = {
  id: unknown;
  sku?: unknown;
  name?: unknown;
  category?: unknown;
  price?: unknown;
  cost?: unknown;
  trackStock?: unknown;
  stock?: unknown;
  lowStockThreshold?: unknown;
  unit?: unknown;
  unitLabel?: unknown;
  taxCategory?: unknown;
  priceTiersEnabled?: unknown;
  wholesalePrice?: unknown;
  wholesaleMinQty?: unknown;
  bulkPrice?: unknown;
  bulkMinQty?: unknown;
};

export type BulkUpdateResult = {
  updated: number;
  notFound: { row: number; label: string }[];
  failed: { row: number; error: string }[];
};

// Unlike bulkImportProducts, this never creates a product — every row must
// match an existing product (by its internal id, see ProductUpdateRowSchema),
// and only the columns actually filled in on that row get changed (see
// ProductUpdateRowSchema's blank-means-unchanged semantics). Meant for
// mass-editing price/stock/etc. on an inventory export, not for adding new
// products.
export async function bulkUpdateProducts(rows: BulkUpdateRow[]): Promise<BulkUpdateResult> {
  const session = await requireManager();
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return {
      updated: 0,
      notFound: [],
      failed: [{ row: 0, error: 'Selecciona una sucursal antes de actualizar — no se puede con "Todas las sucursales".' }],
    };
  }
  const branchId = session.branchId;
  let updated = 0;
  const notFound: { row: number; label: string }[] = [];
  const failed: { row: number; error: string }[] = [];

  await withTenant(companyId, async (tx) => {
    for (let i = 0; i < rows.length; i++) {
      const parsed = ProductUpdateRowSchema.safeParse(rows[i]);
      if (!parsed.success) {
        failed.push({ row: i + 1, error: parsed.error.issues[0]?.message ?? "Datos inválidos" });
        continue;
      }

      const {
        id,
        sku,
        name,
        category,
        price,
        cost,
        trackStock,
        stock,
        lowStockThreshold,
        unit,
        unitLabel,
        taxCategory,
        priceTiersEnabled,
        wholesalePrice,
        wholesaleMinQty,
        bulkPrice,
        bulkMinQty,
      } = parsed.data;
      await tx.$queryRaw`
        SELECT "id" FROM "Product"
        WHERE "id" = ${id} AND "companyId" = ${companyId} AND "branchId" = ${branchId}
        FOR UPDATE
      `;
      const existing = await tx.product.findFirst({ where: { id, companyId, branchId } });
      if (!existing) {
        notFound.push({ row: i + 1, label: name ?? sku ?? id });
        continue;
      }

      const data: Prisma.ProductUpdateInput = {};
      const effUnit = unit ?? existing.unit;
      if (unit !== undefined) {
        if (unit.startsWith("__desconocida__:")) {
          failed.push({ row: i + 1, error: `No reconozco la unidad «${unit.slice(16)}». Usa unidad, litro, ml, kg, g, metro, caja... o «otra» con su nombre.` });
          continue;
        }
        if (unit === "otra" && !(unitLabel ?? existing.unitLabel)) {
          failed.push({ row: i + 1, error: "Para la unidad «otra» escribe también su nombre (por ejemplo: rollo, saco)" });
          continue;
        }
        const cols = unitColumns({ unit, unitLabel: unitLabel ?? existing.unitLabel ?? undefined });
        data.unit = cols.unit;
        data.unitLabel = cols.unitLabel;
      }
      if (stock !== undefined) {
        const chk = validateQty(stock, effUnit, { allowZero: true });
        if (!chk.ok) {
          failed.push({ row: i + 1, error: chk.error });
          continue;
        }
      }
      if (sku !== undefined) data.sku = sku;
      if (name !== undefined) data.name = name;
      if (category !== undefined) data.category = category;
      if (price !== undefined) data.priceCents = price;
      if (cost !== undefined) data.costCents = cost;
      if (trackStock !== undefined) data.trackStock = trackStock;
      if (stock !== undefined) {
        data.stock = stock;
        // Only auto-toggle from the stock count when this product actually
        // tracks stock (using whatever trackStock ends up being after this
        // same row's own edit, if it also changed it).
        const effectiveTrackStock = trackStock ?? existing.trackStock;
        if (effectiveTrackStock) data.isActive = stock > 0;
      }
      if (lowStockThreshold !== undefined) data.lowStockThreshold = lowStockThreshold;
      if (taxCategory !== undefined) data.taxCategory = taxCategory;
      if (priceTiersEnabled !== undefined) data.priceTiersEnabled = priceTiersEnabled;
      if (wholesalePrice !== undefined) data.wholesalePriceCents = wholesalePrice;
      if (wholesaleMinQty !== undefined) data.wholesaleMinQty = wholesaleMinQty;
      if (bulkPrice !== undefined) data.bulkPriceCents = bulkPrice;
      if (bulkMinQty !== undefined) data.bulkMinQty = bulkMinQty;

      try {
        if (!existing.trackStock && trackStock === true) {
          await rebaseInvexLevels(tx, { companyId, branchId, productId: existing.id, stock: toQty(existing.stock) });
        }
        await tx.product.update({ where: { id: existing.id }, data });
        if (stock !== undefined && stock !== toQty(existing.stock)) await recordStockMovement(tx, {
          companyId, branchId, productId: existing.id, productName: existing.name, actorId, actorName,
          reason: "ADJUSTMENT", sourceType: "bulk_update", sourceId: existing.id,
          quantityChange: subQty(stock, toQty(existing.stock)), stockBefore: toQty(existing.stock),
        });
        updated++;
      } catch {
        failed.push({ row: i + 1, error: "No se pudo actualizar (¿SKU duplicado?)" });
      }
    }
  });

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { updated, notFound, failed };
}

// Consumo interno: mercancía que sale del inventario para uso de la propia
// empresa (no es una venta). Descuenta el stock y queda en el historial de
// movimientos del producto.
export async function registerInternalUse(
  productId: string,
  quantity: number,
  note?: string,
  taker?: { kind: "SOCIO" | "PERSONAL"; name: string }
): Promise<ActionResult> {
  const session = await requireManagerOrPermission("admin");
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return { success: false, error: 'Selecciona una sucursal — no se puede con "Todas las sucursales".' };
  }
  const branchId = session.branchId;
  try {
    await withTenant(companyId, async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} AND "companyId" = ${companyId} AND "branchId" = ${branchId} FOR UPDATE`;
      const product = await tx.product.findFirst({ where: { id: productId, companyId, branchId } });
      if (!product) throw new Error("Producto no encontrado");
      if (!product.trackStock) throw new Error("Este producto no lleva control de existencias");
      const chk = validateQty(quantity, product.unit);
      if (!chk.ok) throw new Error(chk.error);
      const current = toQty(product.stock);
      if (current < quantity) throw new Error(`Solo hay ${formatQtyUnit(current, product.unit, product.unitLabel)} en existencia`);
      const after = subQty(current, quantity);
      await tx.product.update({ where: { id: product.id }, data: { stock: after, isActive: after > 0 } });
      await recordStockMovement(tx, {
        companyId, branchId, productId: product.id, productName: product.name, actorId, actorName,
        reason: "INTERNAL_USE",
        sourceType: taker?.name.trim()
          ? `taker:${taker.kind}|${taker.name.trim().slice(0, 60).replace(/\|/g, " ")}|${(note ?? "").trim().slice(0, 120)}`
          : note?.trim() ? `note:${note.trim().slice(0, 120)}` : "internal_use",
        quantityChange: -quantity, stockBefore: current,
      });
    });
  } catch (err) {
    return { success: false, error: userErrorMessage(err, "No se pudo registrar el consumo") };
  }

  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}

export type InternalUseRow = {
  id: string;
  date: string;
  productName: string;
  quantity: number;
  costCents: number;
  kind: "SOCIO" | "PERSONAL" | null;
  who: string;
  note: string;
};

function parseTaker(sourceType: string | null, actorName: string) {
  if (sourceType?.startsWith("taker:")) {
    const [head, name, ...rest] = sourceType.slice(6).split("|");
    return { kind: (head === "SOCIO" ? "SOCIO" : "PERSONAL") as "SOCIO" | "PERSONAL", who: name || actorName, note: rest.join("|") };
  }
  if (sourceType?.startsWith("note:")) return { kind: null, who: actorName, note: sourceType.slice(5) };
  return { kind: null, who: actorName, note: "" };
}

export async function listInternalUse(): Promise<InternalUseRow[]> {
  const session = await requireManagerOrPermission("admin");
  const { companyId } = session;
  return withTenant(companyId, async (tx) => {
    let moves = await tx.stockMovement.findMany({
      where: { companyId, reason: "INTERNAL_USE", ...(session.branchId ? { branchId: session.branchId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    const reversed = new Set(
      (await tx.stockMovement.findMany({
        where: { companyId, sourceType: "internal_use_void", sourceId: { in: moves.map((m) => m.id) } },
        select: { sourceId: true },
      })).map((r) => r.sourceId)
    );
    moves = moves.filter((m) => !reversed.has(m.id));
    const ids = [...new Set(moves.map((m) => m.productId).filter((x): x is string => !!x))];
    const products = await tx.product.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, costCents: true } });
    const cost = new Map(products.map((p) => [p.id, p.costCents ?? 0]));
    return moves.map((m) => {
      const t = parseTaker(m.sourceType, m.actorName);
      const qty = Math.abs(toQty(m.quantityChange));
      return {
        id: m.id,
        date: m.createdAt.toISOString(),
        productName: m.productName,
        quantity: qty,
        costCents: (m.productId ? cost.get(m.productId) ?? 0 : 0) * qty,
        ...t,
      };
    });
  });
}

// Eliminar un retiro devuelve la mercancía al inventario. No se borra el movimiento original: se registra uno inverso
// (así la cadena de existencias y la auditoría quedan intactas) y el retiro deja de listarse.
export async function deleteInternalUse(movementId: string): Promise<ActionResult> {
  const session = await requireManagerOrPermission("admin");
  const { companyId, userId: actorId, sellerName: actorName } = session;
  let affectedBranch: string | null = null;
  try {
    await withTenant(companyId, async (tx) => {
      const m = await tx.stockMovement.findFirst({
        where: { id: movementId, companyId, reason: "INTERNAL_USE", ...(session.branchId ? { branchId: session.branchId } : {}) },
      });
      if (!m) throw new Error("Retiro no encontrado");
      const already = await tx.stockMovement.findFirst({ where: { companyId, sourceType: "internal_use_void", sourceId: m.id }, select: { id: true } });
      if (already) throw new Error("Este retiro ya fue eliminado");
      affectedBranch = m.branchId;
      if (m.productId) {
        const qty = Math.abs(toQty(m.quantityChange));
        const qtyText = qty.toFixed(3);
        const rows = await tx.$queryRaw<{ stock: unknown }[]>`
          UPDATE "Product" SET "stock" = "stock" + ${qtyText}::numeric, "isActive" = true
          WHERE "id" = ${m.productId} AND "companyId" = ${companyId} AND "branchId" = ${m.branchId} AND "trackStock" = true
          RETURNING "stock"
        `;
        if (rows[0]) {
          await recordStockMovement(tx, {
            companyId, branchId: m.branchId, productId: m.productId, productName: m.productName, actorId, actorName,
            reason: "ADJUSTMENT", sourceType: "internal_use_void", sourceId: m.id,
            quantityChange: qty, stockBefore: subQty(toQty(rows[0].stock), qty),
          });
        } else {
          await tx.stockMovement.create({
            data: {
              companyId, branchId: m.branchId, productId: m.productId, productName: m.productName, actorId, actorName,
              reason: "ADJUSTMENT", sourceType: "internal_use_void", sourceId: m.id, quantityChange: 0, stockBefore: 0, stockAfter: 0,
            },
          });
        }
      }
    });
  } catch (err) {
    return { success: false, error: userErrorMessage(err, "No se pudo eliminar") };
  }
  await invalidateProductsCache(companyId, affectedBranch);
  revalidatePath("/accounting/consumption");
  revalidatePath("/inventory");
  revalidatePath("/pos");
  return { success: true };
}

// Ajuste manual de existencias: Entrada suma, Salida resta y Conteo físico fija la cantidad contada.
// Todo queda en el historial de movimientos del producto con motivo «ADJUSTMENT».
export async function adjustStock(
  productId: string,
  type: "ENTRADA" | "SALIDA" | "CONTEO",
  quantity: number,
  note?: string
): Promise<ActionResult> {
  const session = await requireManager();
  const { companyId, userId: actorId, sellerName: actorName } = session;
  if (!session.branchId) {
    return { success: false, error: 'Selecciona una sucursal — no se puede con "Todas las sucursales".' };
  }
  const branchId = session.branchId;
  try {
    await withTenant(companyId, async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} AND "companyId" = ${companyId} AND "branchId" = ${branchId} FOR UPDATE`;
      const product = await tx.product.findFirst({ where: { id: productId, companyId, branchId } });
      if (!product) throw new Error("Producto no encontrado");
      if (!product.trackStock) throw new Error("Este producto no lleva control de existencias");
      const chk = validateQty(quantity, product.unit, { allowZero: type === "CONTEO" });
      if (!chk.ok) throw new Error(chk.error);
      const current = toQty(product.stock);
      const after = type === "ENTRADA" ? addQty(current, quantity) : type === "SALIDA" ? subQty(current, quantity) : chk.qty;
      if (after < 0) throw new Error(`Solo hay ${formatQtyUnit(current, product.unit, product.unitLabel)} en existencia`);
      await tx.product.update({ where: { id: product.id }, data: { stock: after, isActive: after > 0 ? true : product.isActive } });
      await recordStockMovement(tx, {
        companyId, branchId, productId: product.id, productName: product.name, actorId, actorName,
        reason: "ADJUSTMENT",
        sourceType: `${type.toLowerCase()}${note?.trim() ? `:${note.trim().slice(0, 120)}` : ""}`,
        quantityChange: subQty(after, current), stockBefore: current, stockAfter: after,
      });
    });
  } catch (err) {
    return { success: false, error: userErrorMessage(err, "No se pudo ajustar") };
  }
  await invalidateProductsCache(companyId, branchId);
  revalidatePath("/inventory");
  revalidatePath("/pos");
  void notifyLive(posChannel(companyId), "product");
  return { success: true };
}
