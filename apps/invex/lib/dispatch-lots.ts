import { createHash } from "node:crypto";
import { Prisma, type InvexDispatchLot } from "@prisma/client";

type Tx = Prisma.TransactionClient;
type Scope = { companyId: string; branchId: string };
type Line = { id: string; productId: string; warehouseId: string; locationId: string; quantity: Prisma.Decimal };
type Dispatch = { id: string; warehouseId: string; reservedUntil: Date | null };
type Level = {
  id: string; productId: string; warehouseId: string; locationId: string; locationCode: string;
  batchNumber: string | null; expirationDate: Date | null; expired: boolean; active: boolean;
  physical: Prisma.Decimal; held: Prisma.Decimal;
};
export type LotBalance = Pick<Level, "id" | "productId" | "warehouseId" | "locationId" | "batchNumber" | "expired"> & {
  expirationDate: string | null; physical: number; blocked: number; reserved: number; available: number;
};

export class ReservationError extends Error {}
export const reservationMinutes = 60;
const zero = new Prisma.Decimal(0);
const dateKey = (value: Date | null) => value?.toISOString().slice(0,10) ?? null;

// Time comes from PostgreSQL after acquiring product locks. An expired draft
// stops consuming availability without a background task or stock movement.
async function readLevels(tx: Tx, scope: Scope, ids: string[], ignoreDispatch?: string) {
  if (!ids.length) return [];
  return tx.$queryRaw<Level[]>`
    WITH holds AS (
      SELECT a."levelId", sum(a.quantity) AS held
      FROM "InvexDispatchLot" a
      JOIN "InvexDispatch" d ON d.id = a."dispatchId" AND d."companyId" = a."companyId" AND d."branchId" = a."branchId"
      WHERE a."companyId" = ${scope.companyId} AND a."branchId" = ${scope.branchId}
        AND a."productId" IN (${Prisma.join(ids)})
        AND d.status = 'DRAFT' AND d."reservedUntil" > (statement_timestamp() AT TIME ZONE 'UTC')
        ${ignoreDispatch ? Prisma.sql`AND d.id <> ${ignoreDispatch}` : Prisma.empty}
      GROUP BY a."levelId"
    )
    SELECT l.id, l."productId", l."warehouseId", l."locationId", l."batchNumber", l."expirationDate",
      p.code AS "locationCode", (p."isActive" AND w."isActive") AS active,
      COALESCE(l."expirationDate" < (statement_timestamp() AT TIME ZONE 'America/Caracas')::date, false) AS expired,
      l.quantity AS physical, COALESCE(h.held, 0::numeric) AS held
    FROM "InvexInventoryLevel" l
    JOIN "InvexLocation" p ON p.id = l."locationId" AND p."warehouseId" = l."warehouseId"
      AND p."branchId" = l."branchId" AND p."companyId" = l."companyId"
    JOIN "InvexWarehouse" w ON w.id = l."warehouseId" AND w."branchId" = l."branchId" AND w."companyId" = l."companyId"
    LEFT JOIN holds h ON h."levelId" = l.id
    WHERE l."companyId" = ${scope.companyId} AND l."branchId" = ${scope.branchId}
      AND l."productId" IN (${Prisma.join(ids)}) AND l.quantity > 0
    ORDER BY l."expirationDate" ASC NULLS LAST, l."createdAt" ASC, l.id ASC
  `;
}

function free(level: Level) {
  return level.expired || !level.active ? zero : Prisma.Decimal.max(zero, level.physical.minus(level.held));
}

export async function loadLotBalances(tx: Tx, scope: Scope, productIds: string[]): Promise<LotBalance[]> {
  const levels = await readLevels(tx, scope, productIds);
  return levels.map(l => {
    const blocked = l.expired || !l.active;
    return {
      id: l.id, productId: l.productId, warehouseId: l.warehouseId, locationId: l.locationId,
      batchNumber: l.batchNumber, expirationDate: dateKey(l.expirationDate), expired: l.expired,
      physical: Number(l.physical), blocked: blocked ? Number(l.physical) : 0,
      reserved: blocked ? 0 : Number(l.held), available: Number(free(l)),
    };
  });
}

// Compare exactly what the operator reviewed, even if a scan ID is reused.
export function dispatchVersion(dispatch: Dispatch, rows: Omit<Line, "warehouseId">[], lots: InvexDispatchLot[]) {
  const lines = rows.map(r => JSON.stringify([r.id, r.productId, r.locationId, r.quantity.toString()])).sort();
  const allocations = lots.map(l => JSON.stringify([
    l.dispatchItemId, l.levelId, l.quantity.toString(), l.batchNumber, l.expirationDate, l.locationCode,
  ])).sort();
  return createHash("sha256").update(JSON.stringify([dispatch.id, dispatch.warehouseId, dispatch.reservedUntil, lines, allocations])).digest("hex");
}

export async function dbNow(tx: Tx) {
  const [row] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS now`;
  return row.now;
}

// Caller holds the document and product locks. Append reserves only the new
// line. Explicit re-preparation replaces the entire allocation atomically.
export async function reserveLines(tx: Tx, scope: Scope, dispatch: Dispatch, lines: Line[], replace: boolean) {
  const now = await dbNow(tx);
  if (!replace && dispatch.reservedUntil && dispatch.reservedUntil <= now) {
    throw new ReservationError("La reserva venció. Vuelve a reservar el borrador y revisa los lotes.");
  }
  const where = { ...scope, dispatchId: dispatch.id };
  if (replace) await tx.invexDispatchLot.deleteMany({ where });
  const levels = await readLevels(tx, scope, [...new Set(lines.map(line => line.productId))]);
  const remaining = new Map(levels.map(level => [level.id, free(level)]));
  const allocations: Prisma.InvexDispatchLotCreateManyInput[] = [];
  for (const line of lines) {
    let needed = new Prisma.Decimal(line.quantity);
    for (const l of levels) {
      if (l.productId !== line.productId || l.warehouseId !== dispatch.warehouseId ||
          line.warehouseId !== dispatch.warehouseId || l.locationId !== line.locationId) continue;
      const left = remaining.get(l.id)!;
      if (left.lte(0)) continue;
      const quantity = Prisma.Decimal.min(needed, left);
      allocations.push({
        ...where, dispatchItemId: line.id, levelId: l.id, productId: l.productId, warehouseId: l.warehouseId,
        locationId: l.locationId, locationCode: l.locationCode, batchNumber: l.batchNumber,
        expirationDate: l.expirationDate, quantity,
      });
      remaining.set(l.id, left.minus(quantity));
      needed = needed.minus(quantity);
      if (needed.isZero()) break;
    }
    if (needed.gt(0)) {
      throw new ReservationError(`Saldo insuficiente en esta ubicación. Disponible para la línea: ${new Prisma.Decimal(line.quantity).minus(needed).toFixed(3)}. Revisa las reservas y los lotes vencidos.`);
    }
  }
  await tx.invexDispatchLot.createMany({data: allocations});
  if (replace || !dispatch.reservedUntil) {
    await tx.invexDispatch.update({
      where: { id: dispatch.id, ...scope },
      data: { reservedUntil: new Date(now.getTime() + reservationMinutes * 60_000) },
    });
  }
}

// Never substitute another lot at signature time. A changed lot requires
// explicit preparation again, so the physical pick stays auditable.
export async function consumeReservation(tx: Tx, scope: Scope, dispatch: Dispatch, items: Line[], lots: InvexDispatchLot[]) {
  if (!dispatch.reservedUntil || dispatch.reservedUntil <= await dbNow(tx)) {
    throw new ReservationError("La reserva no está activa. Vuelve a reservar los productos antes de firmar.");
  }
  const levels = await readLevels(tx, scope, [...new Set(items.map(item => item.productId))], dispatch.id);
  const byLevel = new Map(levels.map(level => [level.id, level]));
  const byItem = new Map(items.map(item => [item.id, item]));
  const totals = new Map<string, Prisma.Decimal>();
  const deductions = new Map<string, Prisma.Decimal>();
  for (const lot of lots) {
    const item = byItem.get(lot.dispatchItemId);
    const level = byLevel.get(lot.levelId);
    if (!item || !level || level.expired || !level.active || level.productId !== item.productId ||
        level.locationId !== item.locationId || level.warehouseId !== dispatch.warehouseId ||
        level.batchNumber !== lot.batchNumber || dateKey(level.expirationDate) !== dateKey(lot.expirationDate) ||
        level.locationCode !== lot.locationCode) {
      throw new ReservationError("Un lote venció o cambió su ubicación. Vuelve a reservar y verifica la mercancía.");
    }
    totals.set(item.id, (totals.get(item.id) ?? zero).add(lot.quantity));
    deductions.set(level.id, (deductions.get(level.id) ?? zero).add(lot.quantity));
  }
  if (items.some(item => !totals.get(item.id)?.equals(item.quantity))) {
    throw new ReservationError("El desglose de lotes no coincide con el borrador. Vuelve a reservar.");
  }
  for (const [levelId, quantity] of deductions) {
    const level = byLevel.get(levelId)!;
    const updated = await tx.invexInventoryLevel.updateMany({
      where: { ...scope, id: levelId, warehouseId: dispatch.warehouseId,
        quantity: { gte: quantity.add(level.held) }, expirationDate: level.expirationDate, batchNumber: level.batchNumber },
      data: { quantity: { decrement: quantity } },
    });
    if (updated.count !== 1) throw new ReservationError("El saldo cambió. Revisa la ubicación y vuelve a reservar.");
  }
}
