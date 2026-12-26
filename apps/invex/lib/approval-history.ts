import "server-only";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { decodeApprovalCursor, encodeApprovalCursor } from "@/lib/approval-history-cursor";

const PAGE_SIZE = 25;

export async function listInvexApprovalHistory(input: { query?: string; cursor?: string }) {
  const admin = await requireInvexPlatformAdmin();
  const query = (input.query ?? "").trim().slice(0, 120);
  const cursor = decodeApprovalCursor(input.cursor);
  const rows = await withPlatformAdmin(admin.id, (tx) => tx.registrationRequest.findMany({
    where: {
      companyId: { not: null },
      verifiedAt: { not: null },
      AND: [
        { OR: [{ status: "APPROVED" }, { company: { approvalAudits: { some: { action: { in: ["APPROVED", "REACTIVATED"] } } } } }] },
        ...(cursor ? [{ OR: [{ updatedAt: { lt: cursor.at } }, { updatedAt: cursor.at, id: { lt: cursor.id } }] }] : []),
      ],
      ...(query ? { OR: [
        { companyName: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        { ownerFirstName: { contains: query, mode: "insensitive" } },
        { ownerLastName: { contains: query, mode: "insensitive" } },
      ] } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: {
      id: true, companyName: true, ownerFirstName: true, ownerLastName: true, email: true, phone: true, updatedAt: true,
      company: { select: { approvalAudits: { where: { action: { in: ["APPROVED", "REACTIVATED"] } },
        orderBy: { createdAt: "asc" }, take: 1, select: { createdAt: true } } } },
    },
  }));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    query,
    entries: page.map((row) => ({
      id: row.id,
      approvedAt: row.company?.approvalAudits[0]?.createdAt ?? row.updatedAt,
      hasApprovalDate: Boolean(row.company?.approvalAudits.length),
      companyName: row.companyName,
      contactName: [row.ownerFirstName, row.ownerLastName].filter(Boolean).join(" "),
      email: row.email,
      phone: row.phone,
    })),
    nextCursor: rows.length > PAGE_SIZE && last ? encodeApprovalCursor(last.updatedAt, last.id) : null,
  };
}
