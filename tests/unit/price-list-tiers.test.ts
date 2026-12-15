import { describe, expect, it } from "vitest";
import { getPriceListTiers, priceListTierLabel, PRICE_LIST_TIERS } from "@/lib/price-list-tiers";

const product = {
  priceCents: 1000,
  priceTiersEnabled: true,
  wholesalePriceCents: 850,
  wholesaleMinQty: 12,
  bulkPriceCents: 750,
  bulkMinQty: 50,
};

describe("lista de precios", () => {
  it("incluye precios y mínimos configurados en orden", () => {
    const tiers = getPriceListTiers(product, PRICE_LIST_TIERS);
    expect(tiers.map((t) => [t.tier, t.priceCents, t.minQuantity])).toEqual([
      ["RETAIL", 1000, null], ["WHOLESALE", 850, 12], ["BULK", 750, 50],
    ]);
    expect(priceListTierLabel(tiers[1])).toBe("Mayor (desde 12)");
  });

  it("respeta la selección y la activación por producto", () => {
    expect(getPriceListTiers(product, ["BULK"]).map((t) => t.tier)).toEqual(["BULK"]);
    expect(getPriceListTiers({ ...product, priceTiersEnabled: false }, ["WHOLESALE", "BULK"])).toEqual([]);
    expect(getPriceListTiers({ ...product, bulkMinQty: null }, ["BULK"])).toEqual([]);
    expect(getPriceListTiers({ ...product, wholesalePriceCents: null }, ["WHOLESALE"])).toEqual([]);
  });
});
