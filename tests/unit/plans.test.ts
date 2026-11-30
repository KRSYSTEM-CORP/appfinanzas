import { describe, expect, it } from "vitest";
import { PLANS, amountDueUsdCents, getPlan, normalizePlanId, productLimitMessage, usersText } from "@/lib/plans";
import { creditsRemaining, spendCredits } from "@/lib/assistant";

describe("planes", () => {
  it("solo existen Emprende y Pyme", () => {
    expect(Object.keys(PLANS)).toEqual(["EMPRENDE", "PYME"]);
  });
  it("Emprende cobra $9,99 el primer mes y $12,99 después; Pyme $23,99 sin promoción", () => {
    expect(amountDueUsdCents("EMPRENDE", false)).toBe(999);
    expect(amountDueUsdCents("EMPRENDE", true)).toBe(1299);
    expect(amountDueUsdCents("PYME", false)).toBe(2399);
  });
  it("Emprende: 1 sucursal, 5 usuarios, 500 productos, 20 créditos y Contabilidad", () => {
    const p = PLANS.EMPRENDE;
    expect([p.maxBranches, p.maxUsers, p.maxProducts, p.aiCredits, p.accounting]).toEqual([1, 5, 500, 20, true]);
  });
  it("Pyme: todo ilimitado, 100 créditos y Contabilidad", () => {
    const p = PLANS.PYME;
    expect([p.maxBranches, p.maxUsers, p.maxProducts, p.aiCredits, p.accounting]).toEqual([null, null, null, 100, true]);
    expect(productLimitMessage(p)).toBeNull();
    expect(usersText(p)).toBe("usuarios ilimitados");
  });
  it("normalizePlanId: CORPORATIVO legacy, vacío y desconocido son PYME", () => {
    expect(normalizePlanId("EMPRENDE")).toBe("EMPRENDE");
    expect(normalizePlanId("PYME")).toBe("PYME");
    expect(normalizePlanId("CORPORATIVO")).toBe("PYME");
    expect(normalizePlanId("xyz")).toBe("PYME");
    expect(normalizePlanId(null)).toBe("PYME");
    expect(getPlan("CORPORATIVO").id).toBe("PYME");
    expect(getPlan(undefined).id).toBe("PYME");
  });
  it("créditos de IA: Emprende 20 al mes y se agotan", () => {
    expect(creditsRemaining({ plan: "EMPRENDE", usedThisPeriod: 0, extra: 0 }).total).toBe(20);
    expect(creditsRemaining({ plan: "EMPRENDE", usedThisPeriod: 20, extra: 0 }).total).toBe(0);
    expect(spendCredits({ plan: "EMPRENDE", usedThisPeriod: 20, extra: 0 }, 1)).toBeNull();
    expect(spendCredits({ plan: "EMPRENDE", usedThisPeriod: 19, extra: 0 }, 1)).toEqual({ planUsed: 1, extraUsed: 0 });
  });
});
