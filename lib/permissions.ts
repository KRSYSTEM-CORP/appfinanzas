// Permisos de la preview (12) y roles por defecto. Un rol con permisos editables vive en
// CompanyRole; los usuarios sin rol conservan el comportamiento anterior.

export const PERMISSIONS = [
  { id: "pos", label: "Punto de venta" },
  { id: "inventory", label: "Inventario" },
  { id: "invex", label: "Invex · acceso al almacén" },
  { id: "invex-purchases", label: "Invex · órdenes y reportes" },
  { id: "invex-codes", label: "Invex · administración de códigos" },
  { id: "purchases", label: "Compras y proveedores" },
  { id: "crm", label: "Clientes (CRM)" },
  { id: "admin", label: "Administración" },
  { id: "stats", label: "Estadísticas" },
  { id: "cash", label: "Caja Chica" },
  { id: "branches", label: "Sucursales" },
  { id: "assistant", label: "Asistente IA" },
  { id: "settings", label: "Ajustes y suscripción" },
  { id: "void", label: "Anular ventas" },
  { id: "costs", label: "Ver costos y ganancias" },
] as const;

export type PermissionId = (typeof PERMISSIONS)[number]["id"];
export const ALL_PERMISSIONS: PermissionId[] = PERMISSIONS.map((p) => p.id);

export type DefaultRole = { name: string; baseRole: "GERENTE" | "VENDEDOR"; permissions: PermissionId[] };

export const DEFAULT_ROLES: DefaultRole[] = [
  { name: "Dueño", baseRole: "GERENTE", permissions: ALL_PERMISSIONS },
  { name: "Administrador", baseRole: "GERENTE", permissions: ALL_PERMISSIONS },
  { name: "Gerente", baseRole: "GERENTE", permissions: ALL_PERMISSIONS.filter((p) => p !== "settings") },
  { name: "Cajero", baseRole: "VENDEDOR", permissions: ["pos", "cash", "crm"] },
  { name: "Vendedor", baseRole: "VENDEDOR", permissions: ["pos", "crm"] },
  { name: "Almacenista", baseRole: "VENDEDOR", permissions: ["invex"] },
  { name: "Contador", baseRole: "VENDEDOR", permissions: ["admin", "stats", "purchases", "costs"] },
];

// Sección de la app (lib/sections.ts) -> permiso que la habilita.
export const SECTION_PERMISSION: Record<string, PermissionId> = {
  pos: "pos",
  quotes: "pos",
  inventory: "inventory",
  customers: "crm",
  reports: "cash",
  documents: "admin",
};

// Minutos de inactividad por defecto de cada rol base (editables en Ajustes → Equipo y Seguridad).
export const DEFAULT_LOCK_MINUTES: Record<string, number> = {
  Dueño: 10,
  Administrador: 10,
  Gerente: 5,
  Cajero: 5,
  Vendedor: 5,
  Almacenista: 5,
  Contador: 10,
};
export const LOCK_MINUTE_CHOICES = [5, 10, 15] as const;

// Quién puede crear/editar roles o asignarlos. Tener el permiso «settings» en un
// rol personalizado NO basta: se podría dar gerente a sí mismo. Solo cuentas con
// rol base GERENTE (o el superadmin de la plataforma) administran roles.
export function canAdministerRoles(actor: { role: string; isSuperAdmin?: boolean }): boolean {
  return actor.role === "GERENTE" || actor.isSuperAdmin === true;
}
