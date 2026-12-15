import { PRICE_TIER_LABELS, type PriceTier, type TieredProduct } from "@/lib/pricing";

export const PRICE_LIST_TIERS: PriceTier[] = ["RETAIL", "WHOLESALE", "BULK"];

export type PriceListTier = {
  tier: PriceTier;
  priceCents: number;
  minQuantity: number | null;
};

// Only publish tiers that checkout can actually apply.
export function getPriceListTiers(product: TieredProduct, selected: PriceTier[]): PriceListTier[] {
  const tiers: PriceListTier[] = [{ tier: "RETAIL", priceCents: product.priceCents, minQuantity: null }];
  if (product.priceTiersEnabled) {
    if (product.wholesalePriceCents != null && product.wholesaleMinQty != null && product.wholesaleMinQty > 0) {
      tiers.push({ tier: "WHOLESALE", priceCents: product.wholesalePriceCents, minQuantity: product.wholesaleMinQty });
    }
    if (product.bulkPriceCents != null && product.bulkMinQty != null && product.bulkMinQty > 0) {
      tiers.push({ tier: "BULK", priceCents: product.bulkPriceCents, minQuantity: product.bulkMinQty });
    }
  }
  return tiers.filter(({ tier }) => selected.includes(tier));
}

export function priceListTierLabel(tier: PriceListTier): string {
  const label = PRICE_TIER_LABELS[tier.tier];
  return tier.minQuantity == null ? label : `${label} (desde ${tier.minQuantity})`;
}
