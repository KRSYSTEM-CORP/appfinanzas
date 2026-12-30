import { AppShell } from "@/components/app-shell";
import { ProfileSettings } from "@/components/profile-settings";
import { TeamManagement, type TeamUserRow, type TeamRoleRow } from "@/components/team-management";
import { requireInvexTeamAdmin } from "@/lib/guards";
import { withActiveTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await requireInvexTeamAdmin();
  const data = await withActiveTenant(session, async (tx) => {
    const [users, roles, company, branches] = await Promise.all([
      tx.user.findMany({
        where: { companyId: session.companyId },
        orderBy: [{ status: "asc" }, { firstName: "asc" }, { email: "asc" }],
        select: { id: true, email: true, firstName: true, lastName: true, phone: true, role: true, roleId: true, branchId: true, status: true, pinHash: true },
      }),
      tx.companyRole.findMany({ where: { companyId: session.companyId }, orderBy: { name: "asc" }, select: { id: true, name: true, permissions: true } }),
      tx.company.findUnique({where:{id:session.companyId},select:{sharedLoginUserId:true}}),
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
      profiles: users.map(u=>({id:u.id,name:[u.firstName,u.lastName].filter(Boolean).join(" ") || u.email,hasPin:Boolean(u.pinHash),active:u.status==="ACTIVE"})),
      enabled:Boolean(company?.sharedLoginUserId),
      users: userRows,
      roles: roleRows,
      branches: branches.map((branch) => ({ id: branch.id, name: branch.name, isActive: branch.isActive })),
    };
  });

  return (
    <AppShell session={session} active="/equipo">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="invex-page-title">Equipo y permisos</h1>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[11px] text-ink-muted">
          <span className="size-2 rounded-full bg-green" /> Datos propios de Invex
        </span>
      </section>
      <ProfileSettings users={data.profiles} enabled={data.enabled} roles={data.roles} branches={data.branches} />
      <TeamManagement users={data.users} roles={data.roles} branches={data.branches} currentUserId={session.userId} />
    </AppShell>
  );
}
