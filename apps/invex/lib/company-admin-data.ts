import "server-only";
import { requireInvexPlatformAdmin } from "@/lib/admin-auth";
import { withPlatformAdmin } from "@/lib/db-context";
import { decodeApprovalCursor, encodeApprovalCursor } from "@/lib/approval-history-cursor";
import { COMPANY_DIRECTORY_FILTERS, companyDirectoryFilter, companyDirectoryStatus, companyDirectoryWhere } from "@/lib/company-directory";
import type { Prisma } from "@prisma/client";

const PAGE_SIZE = 25;

export async function listInvexCompanies(input: { query?: string; status?: string; cursor?: string }) {
  const admin = await requireInvexPlatformAdmin();
  const query = (input.query ?? "").trim().slice(0, 120);
  const status = companyDirectoryFilter(input.status);
  const cursor = decodeApprovalCursor(input.cursor);
  const search: Prisma.CompanyWhereInput = query ? { OR: [
    { name: { contains: query, mode: "insensitive" } },
    { fiscalLegalName: { contains: query, mode: "insensitive" } },
    { contactName: { contains: query, mode: "insensitive" } },
    { contactEmail: { contains: query, mode: "insensitive" } },
    { registrationRequests: { some: { email: { contains: query, mode: "insensitive" } } } },
  ] } : {};
  return withPlatformAdmin(admin.id, async (tx) => {
    const [rows, ...counts] = await Promise.all([
      tx.company.findMany({
        where: { AND: [companyDirectoryWhere(status), search,
          ...(cursor ? [{ OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }] : [])] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: PAGE_SIZE + 1,
        select: {
          id: true, name: true, approvalStatus: true, archivedAt: true, createdAt: true,
          contactName: true, contactEmail: true,
          registrationRequests: { where: { verifiedAt: { not: null } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
            select: { ownerFirstName: true, ownerLastName: true, email: true } },
        },
      }),
      ...COMPANY_DIRECTORY_FILTERS.map((filter) => tx.company.count({ where: { AND: [companyDirectoryWhere(filter.key), search] } })),
    ]);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      query, status, counts: Object.fromEntries(COMPANY_DIRECTORY_FILTERS.map((filter, index) => [filter.key, counts[index]])),
      entries: page.map((row) => ({
        id: row.id, name: row.name, status: companyDirectoryStatus({ ...row, verified: row.registrationRequests.length > 0 }), createdAt: row.createdAt,
        contactName: row.contactName || [row.registrationRequests[0]?.ownerFirstName, row.registrationRequests[0]?.ownerLastName].filter(Boolean).join(" "),
        contactEmail: row.contactEmail || row.registrationRequests[0]?.email || null,
      })),
      nextCursor: rows.length > PAGE_SIZE && last ? encodeApprovalCursor(last.createdAt, last.id) : null,
    };
  });
}

function beforeCursor(value?: string) {
  const cursor = decodeApprovalCursor(value);
  return cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {};
}

export async function getInvexCompany(id: string, cursors: { users?: string; audits?: string; requests?: string } = {}) {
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
        users: { where: beforeCursor(cursors.users), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
          select: { id: true, firstName: true, lastName: true, email: true, phone: true, role: true, status: true, createdAt: true } },
        approvalAudits: { where: beforeCursor(cursors.audits), orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
          select: { id: true, action: true, reason: true, createdAt: true, platformAdminId: true } },
      },
    });
    if (!company) return null;
    const request = company.registrationRequests[0];
    const owner = await tx.user.findFirst({
      where: { companyId: id, role: "GERENTE" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { firstName: true, lastName: true, email: true, phone: true },
    });
    const requests = await tx.registrationRequest.findMany({
      where: { companyId: id, verifiedAt: { not: null }, ...beforeCursor(cursors.requests) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
      select: { id: true, companyName: true, ownerFirstName: true, ownerLastName: true, email: true, phone: true,
        createdAt: true, verifiedAt: true, status: true, fiscalLegalName: true, fiscalRif: true,
        fiscalAddress: true, fiscalPhone: true, businessCountry: true, businessWhatsapp: true,
        businessInstagram: true, ownerPhone: true },
    });
    const next = (rows: Array<{ createdAt: Date; id: string }>) => rows.length > 50
      ? encodeApprovalCursor(rows[49].createdAt, rows[49].id) : null;
    return {
      ...company,
      hasVerifiedRegistration: company.registrationRequests.length > 0,
      users: company.users.slice(0, 50), approvalAudits: company.approvalAudits.slice(0, 50), requests: requests.slice(0, 50),
      nextUsers: next(company.users), nextAudits: next(company.approvalAudits), nextRequests: next(requests),
      contactName: company.contactName || [request?.ownerFirstName || owner?.firstName, request?.ownerLastName || owner?.lastName].filter(Boolean).join(" ") || null,
      contactEmail: company.contactEmail || request?.email || owner?.email || null,
      ownerPhone: company.ownerPhone || request?.phone || owner?.phone || null,
      canReactivate: company.approvalStatus === "SUSPENDED" && !company.archivedAt && Boolean(
        await tx.invexApprovalAudit.findFirst({ where: { companyId: id, action: "APPROVED" }, select: { id: true } }),
      ),
    };
  });
}
