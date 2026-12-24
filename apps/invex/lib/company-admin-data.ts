import "server-only";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { decodeApprovalCursor, encodeApprovalCursor } from "@/lib/approval-history-cursor";

const PAGE_SIZE = 25;

export async function listInvexCompanies(input: { query?: string; status?: string; cursor?: string }) {
  const admin = await requireInvexPlatformAdmin();
  const query = (input.query ?? "").trim().slice(0, 120);
  const status = ["APPROVED", "SUSPENDED", "PENDING", "REJECTED", "DELETED"].includes(input.status ?? "") ? input.status! : "";
  const cursor = decodeApprovalCursor(input.cursor);
  const rows = await withPlatformAdmin(admin.id, (tx) => tx.company.findMany({
    where: {
      ...(status === "DELETED" ? { archivedAt: { not: null } } :
        status ? { approvalStatus: status as "APPROVED" | "SUSPENDED" | "PENDING" | "REJECTED", archivedAt: null } : {}),
      ...(query ? { OR: [
        { name: { contains: query, mode: "insensitive" } },
        { fiscalLegalName: { contains: query, mode: "insensitive" } },
        { contactName: { contains: query, mode: "insensitive" } },
        { contactEmail: { contains: query, mode: "insensitive" } },
        { registrationRequests: { some: { email: { contains: query, mode: "insensitive" } } } },
      ] } : {}),
      ...(cursor ? { AND: [{ OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }] } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: {
      id: true, name: true, approvalStatus: true, archivedAt: true, createdAt: true,
      contactName: true, contactEmail: true,
      registrationRequests: { where: { verifiedAt: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
        select: { ownerFirstName: true, ownerLastName: true, email: true } },
    },
  }));
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    query, status,
    entries: page.map((row) => ({
      id: row.id, name: row.name, status: row.archivedAt ? "DELETED" : row.approvalStatus, createdAt: row.createdAt,
      contactName: row.contactName || [row.registrationRequests[0]?.ownerFirstName, row.registrationRequests[0]?.ownerLastName].filter(Boolean).join(" "),
      contactEmail: row.contactEmail || row.registrationRequests[0]?.email || null,
    })),
    nextCursor: rows.length > PAGE_SIZE && last ? encodeApprovalCursor(last.createdAt, last.id) : null,
  };
}

export async function getInvexCompany(id: string) {
  const admin = await requireInvexPlatformAdmin();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  return withPlatformAdmin(admin.id, async (tx) => {
    const company = await tx.company.findUnique({
      where: { id },
      select: {
        id: true, name: true, phone: true, approvalStatus: true, createdAt: true, updatedAt: true,
        approvedAt: true, rejectedAt: true, rejectionReason: true, suspendedAt: true, suspensionReason: true,
        archivedAt: true, archiveReason: true, fiscalLegalName: true, fiscalRif: true, fiscalAddress: true,
        fiscalPhone: true, businessCountry: true, businessWhatsapp: true, businessInstagram: true,
        contactName: true, contactEmail: true, ownerPhone: true,
        registrationRequests: { where: { verifiedAt: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
          select: { ownerFirstName: true, ownerLastName: true, email: true, phone: true, createdAt: true, verifiedAt: true } },
        users: { where: { role: "GERENTE" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 51,
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, status: true, createdAt: true } },
        approvalAudits: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
          select: { id: true, action: true, reason: true, createdAt: true, platformAdminId: true } },
      },
    });
    if (!company) return null;
    const request = company.registrationRequests[0];
    const owner = company.users[0];
    return {
      ...company,
      contactName: company.contactName || [request?.ownerFirstName || owner?.firstName, request?.ownerLastName || owner?.lastName].filter(Boolean).join(" ") || null,
      contactEmail: company.contactEmail || request?.email || owner?.email || null,
      ownerPhone: company.ownerPhone || request?.phone || owner?.phone || null,
      canReactivate: company.approvalStatus === "SUSPENDED" && !company.archivedAt && Boolean(
        await tx.invexApprovalAudit.findFirst({ where: { companyId: id, action: "APPROVED" }, select: { id: true } }),
      ),
    };
  });
}
