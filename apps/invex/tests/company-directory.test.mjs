import assert from "node:assert/strict";
import test from "node:test";
import { COMPANY_DIRECTORY_FILTERS, companyDirectoryFilter, companyDirectoryStatus, companyDirectoryWhere } from "../lib/company-directory.ts";
import { appealDirectoryFilter, appealDirectoryStatus } from "../lib/appeal-directory.ts";
import { documentStatusTone } from "../lib/document-status.ts";

test("las empresas históricas sin verificar no se cuentan como pendientes", () => {
  assert.equal(companyDirectoryFilter("PENDING"), "PENDING");
  assert.equal(companyDirectoryFilter("desconocido"), "ALL");
  assert.deepEqual(companyDirectoryWhere("UNVERIFIED"), { registrationRequests: { none: { verifiedAt: { not: null } } } });
  assert.deepEqual(companyDirectoryWhere("PENDING"), {
    registrationRequests: { some: { verifiedAt: { not: null } } }, archivedAt: null, approvalStatus: "PENDING",
  });
  assert.equal(companyDirectoryStatus({ approvalStatus: "PENDING", archivedAt: null, verified: false }), "UNVERIFIED");
  assert.equal(COMPANY_DIRECTORY_FILTERS.length, 7);
});

test("las bajas no aparecen como suspensiones", () => {
  assert.equal(companyDirectoryStatus({ approvalStatus: "SUSPENDED", archivedAt: new Date(), verified: true }), "DELETED");
  assert.equal(companyDirectoryWhere("SUSPENDED").archivedAt, null);
  assert.deepEqual(companyDirectoryWhere("DELETED").archivedAt, { not: null });
});

test("apelaciones resueltas se pueden separar y las cancelaciones se distinguen", () => {
  assert.equal(appealDirectoryStatus(appealDirectoryFilter("aprobadas")), "APPROVED");
  assert.equal(appealDirectoryStatus(appealDirectoryFilter("rechazadas")), "REJECTED");
  assert.deepEqual(appealDirectoryStatus(appealDirectoryFilter("resueltas")), { in: ["APPROVED", "REJECTED"] });
  assert.equal(documentStatusTone("CANCELLED"), "bg-red/10 text-red");
});
