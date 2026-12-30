"use server";

import { requireInvexAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";
import { consumeRateLimit } from "@/lib/rate-limit";
import { productSearchTerms, rankInvoiceProducts, type ProductSuggestion } from "@/lib/invoice-product-match";

export async function suggestInvoiceProducts(descriptions: string[]): Promise<
  { ok: true; suggestions: ProductSuggestion[] } | { ok: false; error: string }
> {
  const session = await requireInvexAdmin();
  if (!session.branchId || !Array.isArray(descriptions) || descriptions.length > 10 ||
    descriptions.some(value => typeof value !== "string" || value.trim().length < 2 || value.length > 500))
    return { ok: false, error: "Las descripciones no son válidas." };
  try {
    if (!await consumeRateLimit("invoice-product-suggest", session.companyId + ":" + session.userId, 60, 60_000))
      return { ok: false, error: "Espera un momento para volver a buscar sugerencias." };
    const branchId = session.branchId;
    const suggestions = await withActiveTenant(session, async tx => {
      const result: ProductSuggestion[] = [];
      for (const description of [...new Set(descriptions.map(value => value.trim()))]) {
        const exactMatch = /[%_\\]/.test(description)
          ? { equals: description } : { equals: description, mode: "insensitive" as const };
        const exact = await tx.product.findMany({
          where: { companyId: session.companyId, branchId, isActive: true, trackStock: true,
            OR: [{ name: exactMatch }, { sku: exactMatch }] },
          select: { id: true, name: true, sku: true, unit: true }, take: 6,
        });
        if (exact.length) {
          result.push(rankInvoiceProducts(description, exact));
          continue;
        }
        // Search only alphanumeric tokens so SQL LIKE wildcards cannot broaden the query.
        const terms = productSearchTerms(description);
        if (!terms.length) { result.push(rankInvoiceProducts(description, [])); continue; }
        const candidates = await tx.product.findMany({
          where: { companyId: session.companyId, branchId, isActive: true, trackStock: true,
            OR: terms.flatMap(term => [
              { name: { contains: term, mode: "insensitive" as const } },
              { sku: { contains: term, mode: "insensitive" as const } },
            ]) },
          select: { id: true, name: true, sku: true, unit: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 80,
        });
        const ranked = rankInvoiceProducts(description, [...exact, ...candidates]);
        if (candidates.length === 80 && !exact.length) ranked.automaticId = null;
        result.push(ranked);
      }
      return result;
    });
    return { ok: true, suggestions };
  } catch { return { ok: false, error: "No se pudieron cargar las sugerencias del catálogo." }; }
}
