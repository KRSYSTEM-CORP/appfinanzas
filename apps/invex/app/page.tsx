import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getInvexPlatformAdmin } from "@/lib/admin-auth";

export default async function HomePage() {
  if (await getInvexPlatformAdmin()) redirect("/admin/aprobaciones");
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.canManageWarehouse) redirect("/inventario");
  if (session.canManagePurchases) redirect("/ordenes");
  if (session.canManageBarcodes) redirect("/codigos");
  redirect("/acceso-denegado");
}
