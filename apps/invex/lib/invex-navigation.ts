export type NavIcon = "home" | "warehouse" | "orders" | "in" | "out" | "codes" | "reports" | "team" | "approvals" | "history" | "companies";
export type NavItem = { href: string; label: string; icon: NavIcon; group: string };

type NavigationPermissions = {
  canManageWarehouse: boolean;
  canManagePurchases: boolean;
  canManageBarcodes: boolean;
  canManageTeam: boolean;
  branchId: string | null;
};

export function invexNavigation(session: NavigationPermissions) {
  const items: NavItem[] = [{ href: "/", label: "Dashboard", icon: "home", group: "Operación" }];
  if (session.canManageWarehouse) items.push({ href: "/inventario", label: "Almacén", icon: "warehouse", group: "Operación" });
  if (session.canManagePurchases) {
    items.push({ href: "/recepciones", label: "Entradas con orden", icon: "in", group: "Operación" });
    items.push({ href: "/entradas-sin-orden", label: "Entradas sin orden", icon: "in", group: "Operación" });
  }
  if (session.canManageWarehouse) items.push({ href: "/salidas", label: "Salidas", icon: "out", group: "Operación" });
  if (session.canManagePurchases) items.push({ href: "/ordenes", label: "Órdenes de compra", icon: "orders", group: "Control" });
  if (session.canManageWarehouse || session.canManagePurchases || session.canManageBarcodes)
    items.push({ href: "/codigos", label: "Códigos", icon: "codes", group: "Control" });
  if (session.canManagePurchases) items.push({ href: "/reportes", label: "Reportes", icon: "reports", group: "Control" });
  if (session.canManageTeam) items.push({ href: "/equipo", label: "Equipo", icon: "team", group: "Administración" });

  const scanItems: NavItem[] = [];
  if (session.branchId) {
    if (session.canManageWarehouse) scanItems.push({ href: "/salidas?escanear=1", label: "Preparar salida", icon: "out", group: "Escaneo" });
    if (session.canManagePurchases) {
      scanItems.push({ href: "/recepciones", label: "Recibir con orden", icon: "in", group: "Escaneo" });
      scanItems.push({ href: "/entradas-sin-orden", label: "Entrada sin orden", icon: "in", group: "Escaneo" });
    }
    if (session.canManageBarcodes || session.canManagePurchases || session.canManageWarehouse)
      scanItems.push({ href: "/codigos", label: "Consultar códigos", icon: "codes", group: "Escaneo" });
  }
  return { items, scanItems };
}
