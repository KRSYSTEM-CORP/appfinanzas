type ProductIntent = {
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  threshold: string;
  barcode: string | null;
  actorId: string;
};

type ExistingProduct = {
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  threshold: string;
  barcode: { value: string; source: string; createdById: string | null } | null;
};

/** A retry must match the original intent before returning the existing item. */
export function matchesProductIntent(existing: ExistingProduct, intent: ProductIntent): boolean {
  const barcode = existing.barcode;
  return Boolean(barcode &&
    existing.name === intent.name && existing.sku === intent.sku &&
    existing.category === intent.category && existing.unit === intent.unit &&
    existing.threshold === intent.threshold && barcode.createdById === intent.actorId &&
    (intent.barcode
      ? barcode.source === "MANUFACTURER" && barcode.value === intent.barcode
      : barcode.source === "INTERNAL"));
}
