import type { Prisma } from "@prisma/client";

export const COMPANY_DIRECTORY_FILTERS = [
  { key: "ALL", label: "Todas las registradas" },
  { key: "APPROVED", label: "Activas" },
  { key: "SUSPENDED", label: "Suspendidas" },
  { key: "DELETED", label: "Dadas de baja" },
  { key: "PENDING", label: "Pendientes" },
  { key: "REJECTED", label: "Rechazadas" },
  { key: "UNVERIFIED", label: "Sin registro verificado" },
] as const;
export type CompanyDirectoryFilter = typeof COMPANY_DIRECTORY_FILTERS[number]["key"];

export function companyDirectoryFilter(value?: string): CompanyDirectoryFilter {
  return COMPANY_DIRECTORY_FILTERS.find((filter) => filter.key === value)?.key ?? "ALL";
}

/** Archived companies have a suspended database status, but belong only to the
 * deleted group. Unverified historical rows are never pending registrations. */
export function companyDirectoryWhere(filter: CompanyDirectoryFilter): Prisma.CompanyWhereInput {
  const verified = { verifiedAt: { not: null } };
  if (filter === "UNVERIFIED") return { registrationRequests: { none: verified } };
  const registered: Prisma.CompanyWhereInput = { registrationRequests: { some: verified } };
  if (filter === "ALL") return registered;
  if (filter === "DELETED") return { ...registered, archivedAt: { not: null } };
  return { ...registered, archivedAt: null, approvalStatus: filter };
}

export function companyDirectoryStatus(company: { approvalStatus: string; archivedAt: Date | null; verified: boolean }) {
  if (!company.verified) return "UNVERIFIED";
  return company.archivedAt ? "DELETED" : company.approvalStatus;
}
