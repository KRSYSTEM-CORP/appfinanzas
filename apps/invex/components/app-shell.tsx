import type { ReactNode } from "react";
import { InvexFrame, type NavItem } from "@/components/invex-navigation";
import { logout, logoutInvexPlatformAdmin } from "@/lib/actions";
import type { InvexSession } from "@/lib/auth";
import type { InvexPlatformAdmin } from "@/lib/admin-auth";

export function AppShell({ session, children }: { session: InvexSession; active: string; children: ReactNode }) {
  const items: NavItem[] = [{ href: "/", label: "Inicio", icon: "home", group: "Operación" }];
  if (session.canManageWarehouse) {
    items.push({ href: "/inventario", label: "Almacén", icon: "warehouse", group: "Operación" });
  }
  if (session.canManagePurchases) {
    items.push({ href: "/recepciones", label: "Entradas", icon: "in", group: "Operación" });
  }
  if (session.canManageWarehouse) {
    items.push({ href: "/salidas", label: "Salidas", icon: "out", group: "Operación" });
  }
  if (session.canManagePurchases) items.push({ href: "/ordenes", label: "Órdenes de compra", icon: "orders", group: "Control" });
  const canScan = session.canManageWarehouse || session.canManagePurchases || session.canManageBarcodes;
  if (canScan) items.push({ href: "/codigos", label: "Códigos", icon: "codes", group: "Control" });
  if (session.canManagePurchases) items.push({ href: "/reportes", label: "Reportes", icon: "reports", group: "Control" });
  if (session.canManageTeam) items.push({ href: "/equipo", label: "Equipo", icon: "team", group: "Administración" });
  return <InvexFrame items={items} company={session.companyName} branch={session.branchName ?? "Todas las sucursales"}
    person={session.displayName} role={session.roleName ?? (session.canManagePurchases ? "Administrador" : "Almacenista")}
    logoutAction={logout} canScan={session.canManageWarehouse && Boolean(session.branchId)}>{children}</InvexFrame>;
}

export function PlatformShell({ admin, children }: { admin: InvexPlatformAdmin; children: ReactNode }) {
  const items: NavItem[] = [
    { href: "/admin/aprobaciones", label: "Aprobaciones", icon: "approvals", group: "Plataforma" },
    { href: "/admin/apelaciones", label: "Apelaciones", icon: "approvals", group: "Plataforma" },
    { href: "/admin/empresas", label: "Empresas", icon: "companies", group: "Plataforma" },
    { href: "/admin/historial", label: "Historial de empresas", icon: "history", group: "Plataforma" },
  ];
  return <InvexFrame items={items} company="KR System" branch="Plataforma" person={admin.name}
    role="Administrador de plataforma" logoutAction={logoutInvexPlatformAdmin}>{children}</InvexFrame>;
}
