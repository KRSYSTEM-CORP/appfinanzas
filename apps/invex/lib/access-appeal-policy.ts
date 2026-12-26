export type AppealKind = "COMPANY" | "USER";

export function availableAppeal(input: {
  userStatus: string; role: string; companyStatus: string; archivedAt: Date | null;
}): AppealKind | null {
  if (input.companyStatus === "SUSPENDED" && input.role === "GERENTE" && input.userStatus !== "PENDING") return "COMPANY";
  if (input.companyStatus === "APPROVED" && !input.archivedAt && input.userStatus === "SUSPENDED") return "USER";
  return null;
}

export function validAppealReason(value: string): boolean {
  return value.trim().length >= 10 && value.trim().length <= 1000;
}

export function validAppealDecisionReason(value: string): boolean {
  return value.trim().length >= 5 && value.trim().length <= 500;
}
