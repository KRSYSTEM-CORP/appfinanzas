import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadContext, owner, sessionFor, type Ctx } from "./helpers";

let ctx: Ctx;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({
  requireManagerOrPermission: async () => sessionFor(ctx),
  requireAccountingManagerOrPermission: async () => sessionFor(ctx),
  requireAdminAccess: async () => sessionFor(ctx),
  requireSectionAccess: async () => sessionFor(ctx),
  requireAccountingPlan: async () => sessionFor(ctx),
  hasPermission: () => true,
  getSession: async () => sessionFor(ctx),
  requireSession: async () => sessionFor(ctx),
  requireManager: async () => sessionFor(ctx),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/cache", () => ({ getOrSetCache: async (_k: string, _t: number, f: () => unknown) => f(), invalidateCache: async () => {} }));

const { adjustStock, updateProduct } = await import("@/lib/actions/products");

let startStock = 0;
let startedAt = new Date();

// Lo mismo que envía el formulario de edición.
function editForm(
  p: { name: string; sku: string | null; category: string | null; priceCents: number; lowStockThreshold: unknown; stock: unknown; unit: string; unitLabel: string | null },
  add: string
) {
  const f = new FormData();
  f.set("name", p.name);
  f.set("sku", p.sku ?? "");
  f.set("category", p.category ?? "");
  f.set("price", String(p.priceCents / 100));
  f.set("trackStock", "true");
  f.set("lowStockThreshold", String(p.lowStockThreshold));
  f.set("unit", p.unit);
  f.set("unitLabel", p.unitLabel ?? "");
  f.set("stock", String(p.stock)); // valor viejo: el servidor no debe usarlo
  f.set("stockAdd", add);
  return f;
}

beforeAll(async () => {
  ctx = await loadContext();
  // This test checks whole-unit validation; the shared fixture may select a
  // decimal-measured product when that product has the highest stock.
  const product = await owner.product.findFirstOrThrow({
    where: { companyId: ctx.companyId, branchId: ctx.branchId, trackStock: true, isActive: true, unit: "unidad", stock: { gte: 20 }, priceTiersEnabled: false },
    orderBy: { stock: "desc" },
  });
  ctx.productId = product.id;
  startStock = Number((await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } })).stock);
});

afterAll(async () => {
  const current = Number((await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } })).stock);
  const difference = startStock - current;
  if (difference > 0) await adjustStock(ctx.productId, "ENTRADA", difference, "integration stock test");
  if (difference < 0) await adjustStock(ctx.productId, "SALIDA", -difference, "integration stock test");
  await owner.stockMovement.deleteMany({
    where: {
      productId: ctx.productId,
      createdAt: { gte: startedAt },
      OR: [
        { sourceType: "product", quantityChange: 7 },
        { sourceType: { startsWith: "salida:integration stock test" } },
        { sourceType: { startsWith: "entrada:integration stock test" } },
      ],
    },
  });
});

describe("Sumar existencias", () => {
  it("suma al stock actual aunque el formulario traiga un número viejo", async () => {
    startedAt = new Date();
    const p = await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } });
    // Una venta ocurre mientras la persona editaba: el stock real baja a p.stock - 3.
    const out = await adjustStock(ctx.productId, "SALIDA", 3, "integration stock test");
    expect(out).toEqual({ success: true });
    const r = await updateProduct(ctx.productId, editForm(p, "7"));
    expect(r).toEqual({ success: true });
    const after = await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } });
    expect(Number(after.stock)).toBe(Number(p.stock) - 3 + 7);
  });

  it("deja el movimiento en el historial del producto", async () => {
    const mv = await owner.stockMovement.findFirst({
      where: { productId: ctx.productId, sourceType: "product", quantityChange: 7 },
      orderBy: { createdAt: "desc" },
    });
    expect(mv).not.toBeNull();
  });

  it("rechaza cantidades negativas o decimales", async () => {
    const p = await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } });
    expect((await updateProduct(ctx.productId, editForm(p, "-5"))).success).toBe(false);
    expect((await updateProduct(ctx.productId, editForm(p, "2.5"))).success).toBe(false);
    const after = await owner.product.findUniqueOrThrow({ where: { id: ctx.productId } });
    expect(Number(after.stock)).toBe(Number(p.stock));
  });
});
