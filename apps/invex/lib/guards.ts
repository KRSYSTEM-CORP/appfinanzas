import "server-only";
import { redirect } from "next/navigation";
import { getSession, type InvexSession } from "@/lib/auth";

export async function requireInvexSession(): Promise<InvexSession> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.isLocked && session.featureEnabled) redirect("/profiles");
  if (session.isLocked) redirect("/acceso-denegado");
  if (!session.hasInvex) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexAdmin(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManagePurchases) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexCodeAdmin(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManageBarcodes) redirect("/acceso-denegado");
  return session;
}
