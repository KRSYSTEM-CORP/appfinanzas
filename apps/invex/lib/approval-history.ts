import "server-only";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { decodeApprovalCursor, encodeApprovalCursor } from "@/lib/approval-history-cursor";

const PAGE_SIZE = 25;

export async function listInvexApprovalHistory(input: { query?: string; cursor?: string }) {
  const admin = await requireInvexPlatformAdmin();
  const query = (input.query ?? "").trim().slice(0, 120);
  const cursor = decodeApprovalCursor(input.cursor);
  const rows = await withPlatformAdmin(admin.id, (tx) => tx.invexApprovalAudit.findMany({
    where: {
      action: "APPROVED",
      ...(query ? { registrationRequest: { is: { companyName: { contains: query, mode: "insensitive" } } } } : {}),
      ...(cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: {
      id: true, companyId: true, createdAt: true,
      registrationRequest: { select: { companyName: true, ownerFirstName: true, ownerLastName: true, email: true, phone: true } },
    },
  }));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    query,
    entries: page.map((row) => ({
      id: row.id,
      companyId: row.companyId,
      approvedAt: row.createdAt,
      companyName: row.registrationRequest?.companyName ?? null,
      contactName: row.registrationRequest
        ? [row.registrationRequest.ownerFirstName, row.registrationRequest.ownerLastName].filter(Boolean).join(" ")
        : null,
      email: row.registrationRequest?.email ?? null,
      phone: row.registrationRequest?.phone ?? null,
    })),
    nextCursor: rows.length > PAGE_SIZE && last ? encodeApprovalCursor(last.createdAt, last.id) : null,
  };
}
