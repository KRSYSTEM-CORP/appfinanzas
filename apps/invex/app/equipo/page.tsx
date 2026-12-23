import { AppShell } from "@/components/app-shell";
import { TeamManagement, type TeamUserRow, type TeamRoleRow } from "@/components/team-management";
import { requireInvexTeamAdmin } from "@/lib/guards";
import { withTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await requireInvexTeamAdmin();
  const data = await withTenant(session.companyId, async (tx) => {
    const [users, roles, branches] = await Promise.all([
      tx.user.findMany({
        where: { companyId: session.companyId },
        orderBy: [{ status: "asc" }, { firstName: "asc" }, { email: "asc" }],
        select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true, roleId: true, branchId: true, status: true },
      }),
      tx.companyRole.findMany({ where: { companyId: session.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true, permissions: true } }),
      tx.branch.findMany({ where: { companyId: session.companyId }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true, isActive: true } }),
    ]);

    const roleById = new Map(roles.map((role) => [role.id, role]));
    const branchById = new Map(branches.map((branch) => [branch.id, branch]));
    const roleRows: TeamRoleRow[] = roles.map((role) => ({
      ...role,
      memberCount: users.filter((user) => user.roleId === role.id).length,
    }));
    const userRows: TeamUserRow[] = users.map((user) => ({
      id: user.id,
      firstName: user.firstName ?? "",
      lastName: user.lastName ?? "",
      email: user.email,
      phone: user.phone,
      status: user.status,
      baseRole: user.role,
      roleId: user.roleId,
      branchId: user.branchId,
      roleName: user.roleId ? roleById.get(user.roleId)?.name ?? "Rol eliminado" : user.role === "GERENTE" ? "Administrador" : "Sin rol" ,
      branchName: user.branchId ? branchById.get(user.branchId)?.name ?? "Sucursal inactiva" : "Todas las sucursales",
    }));

    return {
      users: userRows,
      roles: roleRows,
      branches: branches.map((branch) => ({ id: branch.id, name: branch.name, isActive: branch.isActive })),
    };
  });

  return (
    <AppShell session={session} active="/equipo">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-ink-muted">Acceso de tu empresa</p>
          <h1 className="mt-1 text-[28px] font-semibold tracking-tight sm:text-[34px]">Equipo y permisos</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-ink-muted">Administra las cuentas de Invex y elige qué módulos puede usar cada rol.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11px] text-ink-muted">
          <span className="size-2 rounded-full bg-green" /> Datos propios de Invex
        </span>
      </section>
      <TeamManagement users={data.users} roles={data.roles} branches={data.branches} currentUserId={session.userId} />
    </AppShell>
  );
}
