import { redirect } from "next/navigation";
import { ProfileGate } from "@/components/profile-gate";
import type { InvexProfile } from "@/lib/actions";
import { getSession } from "@/lib/auth";
import { withTenant } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export default async function ProfilesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.featureEnabled) redirect("/acceso-denegado");
  if (!session.isLocked) redirect(session.hasInvex ? "/" : "/acceso-denegado");

  const profiles = await withTenant(session.companyId, async (tx) => {
    const users = await tx.user.findMany({
      where: { companyId: session.companyId, status: "ACTIVE" },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: { id: true, firstName: true, lastName: true, email: true, role: true, roleId: true, photoDataUrl: true, pinHash: true },
    });
    const roleIds = users.flatMap((user) => user.roleId ? [user.roleId] : []);
    const roles = roleIds.length ? await tx.companyRole.findMany({ where: { companyId: session.companyId, id: { in: roleIds } }, select: { id: true, name: true } }) : [];
    const roleNames = new Map(roles.map((role) => [role.id, role.name]));
    const managerPinReady = users.some((user) => user.role === "GERENTE" && user.pinHash != null);
    return users.map((user): InvexProfile => ({
      id: user.id,
      name: user.firstName && user.lastName ? `${user.firstName} ${user.lastName}` : user.email.split("@")[0] ?? "Perfil",
      role: user.role,
      roleName: user.roleId ? roleNames.get(user.roleId) ?? null : null,
      photoDataUrl: user.photoDataUrl,
      access: user.pinHash ? "pin" : user.role === "GERENTE" && !managerPinReady ? "create" : "ask-manager",
      managerPinReady,
    }));
  });

  return <ProfileGate companyName={session.companyName} profiles={profiles} />;
}
