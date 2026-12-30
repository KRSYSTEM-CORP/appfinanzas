export type InvoiceProduct = { id: string; name: string; sku: string | null; unit: string };
export type ProductSuggestion = { description: string; products: InvoiceProduct[]; automaticId: string | null };

const stopWords = new Set(["de", "del", "la", "el", "los", "las", "para", "con", "por", "unidad", "unidades", "caja", "und", "uds"]);
export function normalizeProductName(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function productSearchTerms(description: string): string[] {
  const words = description.match(/[\p{L}\d]+/gu) ?? [];
  const unique = [...new Set(words.filter(word => word.length >= 3 && !stopWords.has(normalizeProductName(word))))];
  const strongest = unique.sort((a, b) => b.length - a.length).slice(0, 3);
  return [...new Set([...strongest, ...strongest.filter(word => word.length >= 6).map(word => word.slice(0, 4))])];
}

function editSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++)
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

function tokens(value: string) {
  return new Set(value.split(" ").filter(word => word && !stopWords.has(word)));
}
function numbers(value: string) {
  return [...value.matchAll(/\d+/g)].map(match => match[0]).sort().join(",");
}
export function rankInvoiceProducts(description: string, candidates: InvoiceProduct[]): ProductSuggestion {
  const query = normalizeProductName(description);
  if (!query) return { description, products: [], automaticId: null };
  const queryTokens = tokens(query);
  const ranked = [...new Map(candidates.map(product => [product.id, product])).values()].map(product => {
    const name = normalizeProductName(product.name);
    const sku = normalizeProductName(product.sku ?? "");
    const exact = query === name || Boolean(sku && query === sku);
    const nameTokens = tokens(name);
    const overlap = [...queryTokens].filter(token => nameTokens.has(token)).length;
    const dice = queryTokens.size + nameTokens.size ? 2 * overlap / (queryTokens.size + nameTokens.size) : 0;
    const similarity = Math.max(editSimilarity(query.slice(0, 200), name.slice(0, 200)), dice * 0.96);
    const score = exact ? 1 : similarity * (numbers(query) === numbers(name) ? 1 : 0.85);
    return { product, score, exact };
  }).filter(item => item.score >= 0.35).sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name));
  const exactMatches = ranked.filter(item => item.exact);
  const automaticId = exactMatches.length === 1 ? exactMatches[0].product.id : null;
  return { description, products: ranked.slice(0, 5).map(item => item.product), automaticId };
}
