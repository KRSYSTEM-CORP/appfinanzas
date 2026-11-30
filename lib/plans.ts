// Planes de suscripción de KR POS. Los precios son en USD y se pagan en
// bolívares a la tasa dólar BCV del día (ver /billing).
// Solo existen dos planes. El enum PlanTier de Prisma conserva CORPORATIVO por
// compatibilidad con empresas antiguas: toda lectura de Company.plan pasa por
// normalizePlanId(), que lo trata como PYME.
export type PlanId = "EMPRENDE" | "PYME";

export type PlanDef = {
  id: PlanId;
  label: string;
  priceUsdCents: number;
  // Solo Emprende: primer mes a este precio para empresas nuevas.
  firstMonthUsdCents?: number;
  // null = usuarios ilimitados.
  maxUsers: number | null;
  // null = ilimitado.
  maxProducts: number | null;
  // null = ilimitadas.
  maxBranches: number | null;
  aiCredits: number;
  accounting: boolean;
  // Texto de la tarjeta de «Mi plan» (copiado de la preview).
  tagline: string;
  features: string[];
};

export const PLANS: Record<PlanId, PlanDef> = {
  EMPRENDE: {
    id: "EMPRENDE", label: "Emprende", priceUsdCents: 1299, firstMonthUsdCents: 999,
    maxUsers: 5, maxProducts: 500, maxBranches: 1, aiCredits: 20, accounting: true,
    tagline: "Todo el sistema para empezar",
    features: [
      "Todos los módulos, incluida Contabilidad",
      "Learning y Asistente IA (20 créditos al mes)",
      "Hasta 5 usuarios (perfiles de trabajadores)",
      "Hasta 500 productos en el inventario",
    ],
  },
  PYME: {
    id: "PYME", label: "Pyme", priceUsdCents: 2399,
    maxUsers: null, maxProducts: null, maxBranches: null, aiCredits: 100, accounting: true,
    tagline: "Sin límites de equipo ni inventario",
    features: [
      "Todo lo de Emprende",
      "Usuarios ilimitados",
      "Productos ilimitados en el inventario",
      "Sucursales sin límite",
      "100 créditos de Asistente IA al mes",
    ],
  },
};

// Único punto que convierte el valor guardado en Company.plan a un plan vigente.
// CORPORATIVO (plan eliminado, sigue en el enum de Prisma) se trata como PYME.
// Sin valor o desconocido cae en PYME: es el plan sin recortes, así que nunca se
// le quita nada a una empresa por un dato faltante.
export function normalizePlanId(raw: string | null | undefined): PlanId {
  return raw === "EMPRENDE" ? "EMPRENDE" : "PYME";
}

export function getPlan(id: string | null | undefined): PlanDef {
  return PLANS[normalizePlanId(id)];
}

// Lo que se cobra ahora: el primer mes de Emprende vale $9,99 solo si la empresa
// aún no tiene ningún pago aprobado; desde el segundo mes, $12,99.
export function amountDueUsdCents(plan: PlanId, hasApprovedPayment: boolean): number {
  const p = PLANS[plan];
  return !hasApprovedPayment && p.firstMonthUsdCents ? p.firstMonthUsdCents : p.priceUsdCents;
}

export function productLimitMessage(plan: PlanDef): string | null {
  return plan.maxProducts == null
    ? null
    : `Tu plan ${plan.label} permite hasta ${plan.maxProducts} productos. Sube de plan para agregar más.`;
}

// Plan más barato que aún alcanza para lo que la empresa usa hoy (usuarios y productos).
export function recommendPlan(usedUsers: number, usedProducts: number): PlanDef {
  const list = Object.values(PLANS);
  return (
    list.find((p) => (p.maxUsers == null || p.maxUsers >= usedUsers) && (p.maxProducts == null || p.maxProducts >= usedProducts)) ??
    list[list.length - 1]
  );
}

// Monto a cobrar por el plan elegido. Si es el plan actual con tarifa personalizada
// del administrador, se respeta esa tarifa; si no, precio de lista (con el primer mes de Emprende).
export function planAmountDueUsdCents(opts: {
  selected: PlanId;
  current: PlanId;
  monthlyFeeUsdCents: number | null;
  hasApprovedPayment: boolean;
}): number {
  const { selected, current, monthlyFeeUsdCents, hasApprovedPayment } = opts;
  if (selected === current && monthlyFeeUsdCents != null && monthlyFeeUsdCents !== PLANS[selected].priceUsdCents) {
    return monthlyFeeUsdCents;
  }
  return amountDueUsdCents(selected, hasApprovedPayment);
}

// El plan solicitado viaja en la nota del reporte de pago (sin migraciones): el
// administrador lo ve al revisar y, al aprobar, se aplica.
const PLAN_NOTE_RE = /^Plan solicitado: (EMPRENDE|PYME|CORPORATIVO)\./;
export function planRequestNote(plan: PlanId, extra?: string): string {
  return `Plan solicitado: ${plan}.${extra?.trim() ? ` ${extra.trim()}` : ""}`;
}
export function parsePlanRequest(note: string | null | undefined): PlanId | null {
  const m = note ? PLAN_NOTE_RE.exec(note) : null;
  return m ? normalizePlanId(m[1]) : null;
}

export function branchLimitMessage(plan: PlanDef): string | null {
  return plan.maxBranches == null
    ? null
    : `Tu plan ${plan.label} incluye ${plan.maxBranches} ${plan.maxBranches === 1 ? "sucursal" : "sucursales"}. Sube de plan para agregar más.`;
}

export function userLimitMessage(plan: PlanDef): string {
  if (plan.maxUsers == null) return `Tu plan ${plan.label} no tiene límite de usuarios.`;
  return `Tu plan ${plan.label} permite hasta ${plan.maxUsers} ${plan.maxUsers === 1 ? "usuario" : "usuarios"}. Sube de plan para agregar más.`;
}

// «1 usuario», «5 usuarios» o «usuarios ilimitados» (Pyme).
export function usersText(plan: Pick<PlanDef, "maxUsers">): string {
  if (plan.maxUsers == null) return "usuarios ilimitados";
  return `${plan.maxUsers} ${plan.maxUsers === 1 ? "usuario" : "usuarios"}`;
}
