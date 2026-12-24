import "server-only";
import { redirect } from "next/navigation";
import { getSession, type InvexSession } from "@/lib/auth";

export async function requireInvexSession(): Promise<InvexSession> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.hasInvex) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexWarehouse(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManageWarehouse) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexBarcodeAccess(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManageWarehouse && !session.canManagePurchases && !session.canManageBarcodes) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexAdmin(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManagePurchases) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexCodeAdmin(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManageBarcodes && !session.canManagePurchases) redirect("/acceso-denegado");
  return session;
}

export async function requireInvexTeamAdmin(): Promise<InvexSession> {
  const session = await requireInvexSession();
  if (!session.canManageTeam) redirect("/acceso-denegado");
  return session;
}
