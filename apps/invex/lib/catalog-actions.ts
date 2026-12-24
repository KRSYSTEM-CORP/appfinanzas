"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireInvexCodeAdmin } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";
import { archiveCatalogProductInTransaction, CatalogError, updateCatalogProductInTransaction } from "@/lib/product-catalog-store";

type CatalogResult = { ok: true } | { ok: false; error: string };
function refreshCatalog() {
  for (const path of ["/codigos", "/codigos/productos", "/inventario", "/ordenes", "/"]) revalidatePath(path);
}

function resultError(error: unknown): CatalogResult {
  if (error instanceof CatalogError) return { ok: false, error: error.message };
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return { ok: false, error: "Ese SKU ya está registrado en esta sucursal." };
  }
  return { ok: false, error: "No pudimos guardar el cambio. Actualiza la página e intenta de nuevo." };
}

export async function updateCatalogProduct(input: {
  id: string; version: string; name: string; sku: string; category: string; lowStockThreshold: string;
}): Promise<CatalogResult> {
  const session = await requireInvexCodeAdmin();
  const branchId = session.branchId;
  if (!branchId) return { ok: false, error: "Tu perfil necesita una sucursal activa." };
  if (!input || ![input.id, input.version, input.name, input.sku, input.category, input.lowStockThreshold].every((value) => typeof value === "string")) {
    return { ok: false, error: "Los datos del producto no son válidos." };
  }
  const name = input.name.trim();
  const sku = input.sku.trim();
  const category = input.category.trim();
  const threshold = input.lowStockThreshold.trim().replace(",", ".");
  if (name.length < 2 || name.length > 160 || sku.length > 100 || category.length > 100 ||
    !/^[a-f0-9]{64}$/.test(input.version) || !/^\d{1,11}(?:\.\d{1,3})?$/.test(threshold)) {
    return { ok: false, error: "Revisa el nombre, SKU, categoría y mínimo de existencias." };
  }
  try {
    await withTenant(session.companyId, async (tx) => {
      await updateCatalogProductInTransaction(tx, { companyId: session.companyId, branchId, userId: session.userId }, {
        id: input.id, version: input.version, name, sku: sku || null, category: category || null, lowStockThreshold: threshold,
      });
    });
    refreshCatalog();
    return { ok: true };
  } catch (error) { return resultError(error); }
}

export async function archiveCatalogProduct(input: { id: string; version: string; confirmed: boolean }): Promise<CatalogResult> {
  const session = await requireInvexCodeAdmin();
  const branchId = session.branchId;
  if (!branchId) return { ok: false, error: "Tu perfil necesita una sucursal activa." };
  if (!input || input.confirmed !== true || typeof input.version !== "string" || !/^[a-f0-9]{64}$/.test(input.version)) {
    return { ok: false, error: "Confirma el archivado del producto." };
  }
  try {
    await withTenant(session.companyId, async (tx) => {
      await archiveCatalogProductInTransaction(tx, { companyId: session.companyId, branchId, userId: session.userId }, input);
    });
    refreshCatalog();
    return { ok: true };
  } catch (error) { return resultError(error); }
}
