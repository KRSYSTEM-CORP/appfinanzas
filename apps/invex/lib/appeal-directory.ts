export const APPEAL_DIRECTORY_FILTERS = [
  { key: "pendientes", status: "PENDING", label: "Pendientes" },
  { key: "aprobadas", status: "APPROVED", label: "Aprobadas" },
  { key: "rechazadas", status: "REJECTED", label: "Rechazadas" },
] as const;
export type AppealDirectoryFilter = typeof APPEAL_DIRECTORY_FILTERS[number]["key"] | "resueltas";

export function appealDirectoryFilter(value: unknown): AppealDirectoryFilter {
  if (value === "resueltas") return value;
  return APPEAL_DIRECTORY_FILTERS.find((item) => item.key === value)?.key ?? "pendientes";
}

export function appealDirectoryStatus(filter: AppealDirectoryFilter): "PENDING" | "APPROVED" | "REJECTED" | { in: ["APPROVED", "REJECTED"] } {
  if (filter === "resueltas") return { in: ["APPROVED", "REJECTED"] };
  return APPEAL_DIRECTORY_FILTERS.find((item) => item.key === filter)?.status ?? "PENDING";
}
