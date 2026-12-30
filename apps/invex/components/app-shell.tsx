import type { ReactNode } from "react";
import { InvexFrame } from "@/components/invex-navigation";
import { invexNavigation, type NavItem } from "@/lib/invex-navigation";
import { ProfileAutoLock } from "@/components/profile-auto-lock";
import { switchProfileAndRedirect } from "@/lib/profile-actions";
import { logout, logoutInvexPlatformAdmin } from "@/lib/actions";
import type { InvexSession } from "@/lib/auth";
import type { InvexPlatformAdmin } from "@/lib/admin-auth";

export function AppShell({ session, children }: { session: InvexSession; active: string; children: ReactNode }) {
  const { items, scanItems } = invexNavigation(session);
  return <InvexFrame items={items} company={session.companyName} branch={session.branchName ?? "Todas las sucursales"}
    person={session.displayName} role={session.roleName ?? (session.canManagePurchases ? "Administrador" : "Almacenista")}
    switchAction={session.sharedProfiles ? switchProfileAndRedirect : undefined} logoutAction={logout} scanItems={scanItems}>{session.sharedProfiles && <ProfileAutoLock />}{children}</InvexFrame>;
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
