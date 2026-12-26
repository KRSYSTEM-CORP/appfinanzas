export const COMPANY_STATUS_LABELS: Record<string, string> = {
  APPROVED: "Activa",
  SUSPENDED: "Suspendida",
  DELETED: "Dada de baja",
  PENDING: "Pendiente",
  REJECTED: "Rechazada",
};

export const COMPANY_EVENT_LABELS: Record<string, string> = {
  APPROVED: "Acceso aprobado",
  SUSPENDED: "Acceso suspendido",
  REACTIVATED: "Acceso reactivado",
  REJECTED: "Solicitud rechazada",
  DELETED: "Baja de empresa",
  CONTACT_UPDATED: "Datos de contacto actualizados",
  USER_REACTIVATED: "Cuenta de usuario reactivada",
};

export function companyStatus(status: string) {
  return COMPANY_STATUS_LABELS[status] ?? status;
}
