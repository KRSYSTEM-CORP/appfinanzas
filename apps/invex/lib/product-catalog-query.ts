import { Prisma } from "@prisma/client";

export type CatalogState = "todos" | "activos" | "eliminados";

export function normalizeCatalogState(value: string): CatalogState {
  if (value === "archivados" || value === "eliminados") return "eliminados";
  return value === "activos" ? "activos" : "todos";
}

// All values are bound parameters. The barcode lookup stays inside the same
// company and branch even if a product identifier is supplied by another tenant.
export function catalogProductFilter(input: {
  companyId: string; branchId: string; state: CatalogState; q: string;
}) {
  const { companyId, branchId, state, q } = input;
  return Prisma.sql`
    p."companyId" = ${companyId} AND p."branchId" = ${branchId}
    AND (${state}::text = 'todos' OR p."isActive" = (${state}::text = 'activos'))
    AND (${q}::text = '' OR strpos(lower(p."name"), lower(${q}::text)) > 0
      OR strpos(lower(coalesce(p."sku", '')), lower(${q}::text)) > 0
      OR strpos(lower(coalesce(p."category", '')), lower(${q}::text)) > 0
      OR EXISTS (SELECT 1 FROM "InvexProductBarcode" b
        WHERE b."companyId" = p."companyId" AND b."branchId" = p."branchId"
          AND b."productId" = p."id" AND strpos(lower(b."barcode"), lower(${q}::text)) > 0))
  `;
}
